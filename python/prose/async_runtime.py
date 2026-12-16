"""Asyncio-based task runtime for Prose concurrency features."""

import asyncio
import contextvars
import inspect
import logging
import re

from . import ast_nodes as AST
from .environment import VerbDefinition
from .errors import CancelledError, ThreadAffinityError
from .signals import ReturnSignal
from .values import (
    FunctionValue,
    SubscriptionValue,
    TaskValue,
    TimerValue,
)

logger = logging.getLogger("prose.async")

current_task_ctx = contextvars.ContextVar("prose_task_ctx", default=None)

UNSET = object()

ASYNC_NODE_CLASSES = (
    AST.AwaitExpr,
    AST.StartExpr,
    AST.ScheduleExpr,
    AST.ListenExpr,
    AST.OnMainThreadExpr,
    AST.WaitStmt,
    AST.TogetherStmt,
)


def contains_async(node, _seen=None):
    if node is None or not isinstance(node, object):
        return False
    if _seen is None:
        _seen = set()
    if isinstance(node, (str, bytes, int, float, bool)):
        return False
    oid = id(node)
    if oid in _seen:
        return False
    _seen.add(oid)
    if isinstance(node, ASYNC_NODE_CLASSES):
        return True
    if getattr(node, "is_worker", False) is True:
        return True
    if isinstance(node, (list, tuple, set)):
        return any(contains_async(item, _seen) for item in node)
    if isinstance(node, dict):
        return any(contains_async(v, _seen) for v in node.values())
    if isinstance(node, AST.ASTNode):
        return any(contains_async(v, _seen) for v in vars(node).values())
    return False


def get_runtime(env):
    root = env.root()
    if getattr(root, "runtime", None) is None:
        root.runtime = {
            "events": {},
            "main_context": None,
            "is_worker": False,
            "on_main_thread": None,
        }
    return root.runtime


def assert_main_thread(interp, action, line=0, column=0):
    runtime = get_runtime(interp.env)
    if runtime.get("is_worker"):
        raise ThreadAffinityError(
            f'{action} is only available on the main thread; use "on main thread"', line, column
        )


class TaskContext:
    def __init__(self, runtime, parent, label="task", scope=None):
        self.runtime = runtime
        self.parent = parent
        self.label = label
        self.cancelled = False
        self.children = set()
        self.scope = scope if scope is not None else (parent.scope if parent else None)
        self.cancel_event = asyncio.Event()
        self.asyncio_task = None
        if parent is not None:
            parent.children.add(self)

    def cancel(self):
        if self.cancelled:
            return
        self.cancelled = True
        self.cancel_event.set()
        for child in list(self.children):
            child.cancel()

    def finish(self):
        if self.parent is not None:
            self.parent.children.discard(self)


def current_context():
    return current_task_ctx.get()


def create_root_context(interp):
    runtime = get_runtime(interp.env)
    ctx = TaskContext(runtime, None, "main")
    runtime["main_context"] = ctx
    return ctx


async def run_in_root_context(ctx, fn):
    token = current_task_ctx.set(ctx)
    try:
        return await fn()
    finally:
        current_task_ctx.reset(token)


def create_scope(parent_scope=None):
    return {"pending": set(), "settled": [], "parent": parent_scope}


def _sync_task_value_state(task_value):
    task = task_value.task
    if task is None:
        return
    if task.cancelled():
        if task_value.state != "cancelled":
            task_value.state = "cancelled"
        return
    exc = task.exception()
    if exc is not None:
        if task_value.state != "cancelled":
            task_value.state = "failed"
            task_value.error = exc
    else:
        if task_value.state != "cancelled":
            task_value.state = "done"
            task_value.result = task.result()


def _call_executor(executor, ctx):
    if not callable(executor):
        return executor
    try:
        sig = inspect.signature(executor)
        positional = [
            p for p in sig.parameters.values()
            if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD, p.VAR_POSITIONAL)
        ]
        has_required = any(
            p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD)
            and p.default is p.empty
            for p in sig.parameters.values()
        )
        if positional and has_required:
            return executor(ctx)
    except (TypeError, ValueError):
        pass
    return executor()


def create_task(interp, executor, label="task", parent=UNSET, scope=UNSET):
    loop = asyncio.get_running_loop()
    runtime = get_runtime(interp.env)
    if parent is UNSET:
        parent_ctx = current_context()
    else:
        parent_ctx = parent
    if parent_ctx and parent_ctx.runtime is not runtime:
        parent_ctx = None
    ctx = TaskContext(runtime, parent_ctx, label)
    if scope is not UNSET:
        ctx.scope = scope
    task_value = TaskValue(None, cancel_fn=ctx.cancel, context=ctx)

    async def runner():
        token = current_task_ctx.set(ctx)
        try:
            if ctx.cancelled:
                raise CancelledError(f"{label} was cancelled")
            result = _call_executor(executor, ctx)
            if inspect.isawaitable(result):
                result = await result
            return result
        finally:
            ctx.finish()
            current_task_ctx.reset(token)

    task = loop.create_task(runner())
    ctx.asyncio_task = task
    task_value.task = task
    registered_scope = ctx.scope
    if registered_scope is not None:
        registered_scope["pending"].add(task_value)

    def on_done(_task):
        _sync_task_value_state(task_value)
        if registered_scope is not None:
            registered_scope["pending"].discard(task_value)
            registered_scope["settled"].append(task_value)

    task.add_done_callback(on_done)
    return task_value


async def _wait_task(task, ctx):
    if task is None:
        return
    if ctx is None:
        try:
            await task
        except asyncio.CancelledError:
            raise CancelledError("Task was cancelled")
        return
    if ctx.cancelled:
        raise CancelledError("Task was cancelled")
    waiter = asyncio.create_task(ctx.cancel_event.wait())
    try:
        done, _ = await asyncio.wait({task, waiter}, return_when=asyncio.FIRST_COMPLETED)
        if task in done:
            return
        raise CancelledError("Task was cancelled")
    finally:
        if not waiter.done():
            waiter.cancel()
        try:
            await waiter
        except BaseException:
            pass


async def await_value(interp, value):
    ctx = current_context()
    if ctx and ctx.cancelled:
        raise CancelledError("Task was cancelled")
    if isinstance(value, TaskValue):
        value.handled = True
        if value.task is not None:
            try:
                await _wait_task(value.task, ctx)
            except CancelledError:
                raise
            except asyncio.CancelledError:
                raise CancelledError("Task was cancelled")
            except BaseException:
                pass
        _sync_task_value_state(value)
        if value.state == "cancelled" or (value.context and value.context.cancelled):
            raise CancelledError("Task was cancelled")
        if value.state == "failed":
            raise value.error
        if value.state == "done":
            return value.result
        if value.task is None:
            raise CancelledError("Task was cancelled")
        return value.result
    if inspect.isawaitable(value):
        task = asyncio.ensure_future(value)
        try:
            await _wait_task(task, ctx)
        except CancelledError:
            task.cancel()
            raise
        if task.cancelled():
            raise CancelledError("Task was cancelled")
        exc = task.exception()
        if exc is not None:
            if isinstance(exc, asyncio.CancelledError):
                raise CancelledError("Task was cancelled")
            raise exc
        return task.result()
    return value


def throw_if_cancelled(ctx=None):
    if ctx is None:
        ctx = current_context()
    if ctx and ctx.cancelled:
        raise CancelledError("Task was cancelled")


async def delay(seconds):
    ctx = current_context()
    throw_if_cancelled(ctx)
    if seconds <= 0:
        return
    sleep_task = asyncio.create_task(asyncio.sleep(seconds))
    if ctx is None:
        await sleep_task
        return
    waiter = asyncio.create_task(ctx.cancel_event.wait())
    try:
        done, _ = await asyncio.wait({sleep_task, waiter}, return_when=asyncio.FIRST_COMPLETED)
        if ctx.cancelled:
            raise CancelledError("Task was cancelled")
        if sleep_task not in done:
            raise CancelledError("Task was cancelled")
    finally:
        if not sleep_task.done():
            sleep_task.cancel()
        if not waiter.done():
            waiter.cancel()
        for t in (sleep_task, waiter):
            try:
                await t
            except BaseException:
                pass


def create_timer(interp, seconds, repeated, callback):
    loop = asyncio.get_running_loop()
    ms = max(0, round(float(seconds) * 1000))
    stopped = False
    handle = None

    def cancel():
        nonlocal stopped, handle
        stopped = True
        if handle is not None:
            handle.cancel()
        handle = None

    timer = TimerValue(cancel)

    def schedule_next():
        nonlocal handle
        if stopped:
            return
        handle = loop.call_later(ms / 1000.0, on_fire)

    def on_fire():
        nonlocal handle
        handle = None
        if stopped:
            return
        loop.create_task(fire())

    async def fire():
        if stopped:
            return
        task_value = create_task(interp, callback, "timer", parent=None)
        try:
            await task_value.task
        except BaseException as exc:
            if not isinstance(exc, (CancelledError, ReturnSignal, asyncio.CancelledError)):
                logger.warning("Timer callback failed: %s", exc)
        if stopped:
            return
        if repeated:
            schedule_next()
        else:
            timer.active = False

    schedule_next()
    return timer


def normalize_event_name(name):
    return re.sub(r"\s+", " ", str(name or "").strip().lower())


def subscribe_event(interp, event_name, definition):
    runtime = get_runtime(interp.env)
    key = normalize_event_name(event_name)
    listeners = runtime["events"].setdefault(key, [])
    record = {"def": definition, "active": True}
    listeners.append(record)

    def cancel():
        record["active"] = False
        try:
            listeners.remove(record)
        except ValueError:
            pass
        if not listeners:
            runtime["events"].pop(key, None)

    return SubscriptionValue(cancel)


def get_event_listeners(env, event_name):
    runtime = get_runtime(env)
    listeners = runtime["events"].get(normalize_event_name(event_name), [])
    return [r for r in listeners if r["active"]]


def create_closure_value(interp, expr):
    params = [s["type"] for s in expr.slots]
    definition = VerbDefinition("given", params, expr.body, interp.env)
    definition.slots = expr.slots
    definition.is_async = contains_async(expr.body)
    return FunctionValue("given", definition)


def cancel_handle(value):
    if value is None or not hasattr(value, "cancel"):
        return False
    if isinstance(value, TaskValue):
        if value.state != "running":
            return False
        value.cancel()
        return True
    if isinstance(value, (TimerValue, SubscriptionValue)):
        if not value.active:
            return False
        value.cancel()
        return True
    value.cancel()
    return True
