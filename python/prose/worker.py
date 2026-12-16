"""Python thread-backed implementation of Prose workers."""

import asyncio
import concurrent.futures
import threading

from .async_runtime import (
    await_value,
    create_root_context,
    create_task,
    current_context,
    get_runtime,
    run_in_root_context,
)
from .environment import Environment, VerbDefinition
from .errors import CancelledError, ProseError, RuntimeError, ThreadAffinityError
from .signals import ReturnSignal
from .values import (
    NULL,
    DictionaryValue,
    EntityValue,
    FunctionValue,
    ListValue,
    NumberValue,
    SubscriptionValue,
    TaskValue,
    TextValue,
    TimerValue,
)


def copy_worker_value(value):
    if value is None or value is NULL:
        return NULL
    if isinstance(value, NumberValue):
        return NumberValue(value.value)
    if isinstance(value, TextValue):
        return TextValue(value.value)
    if isinstance(value, ListValue):
        out = ListValue()
        for item in value.items:
            out.push(copy_worker_value(item))
        return out
    if isinstance(value, DictionaryValue):
        out = DictionaryValue()
        for key, item in value.entries.items():
            out.set(key, copy_worker_value(item))
        return out
    type_name = value.type_name() if hasattr(value, "type_name") else type(value).__name__
    raise RuntimeError(f"Cannot pass {type_name} to a worker")


def _snapshot_env(env):
    values = []
    seen = set()
    scope = env
    while scope is not None:
        for name, value in scope.variables.items():
            if name in seen:
                continue
            seen.add(name)
            try:
                values.append((name, copy_worker_value(value)))
            except Exception:
                pass
        scope = scope.parent
    return values


def _run_worker(interp, name, definition, args, cwd, result_future, main_loop, main_handle_request, holder):
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    holder["loop"] = loop

    worker_env = Environment()
    worker_env.set_cwd(cwd)
    runtime = get_runtime(worker_env)
    runtime["is_worker"] = True
    worker_interp = interp._child(worker_env)

    def bridge(body, line, column, env):
        async def request():
            snapshot = _snapshot_env(env)
            coro = main_handle_request(body, snapshot)
            future = asyncio.run_coroutine_threadsafe(coro, main_loop)
            return await asyncio.wrap_future(future)

        return request()

    runtime["on_main_thread"] = bridge

    async def runner():
        root_ctx = create_root_context(worker_interp)
        holder["ctx"] = root_ctx
        holder["ready"].set()
        token = None

        def set_result(value):
            if not result_future.done():
                result_future.set_result(value)

        def set_error(error):
            if not result_future.done():
                result_future.set_exception(error)

        try:
            from .async_runtime import current_task_ctx

            token = current_task_ctx.set(root_ctx)
            result = await _apply_worker_body(worker_interp, name, definition, args)
            try:
                set_result(copy_worker_value(result))
            except ProseError as exc:
                set_error(RuntimeError(f'Worker "{name}" failed: {exc.message}', exc.line, exc.column))
        except ThreadAffinityError as exc:
            set_error(exc)
        except ProseError as exc:
            set_error(RuntimeError(f'Worker "{name}" failed: {exc.message}', exc.line, exc.column))
        except Exception as exc:
            set_error(RuntimeError(f'Worker "{name}" failed: {exc}'))
        finally:
            if token is not None:
                from .async_runtime import current_task_ctx

                current_task_ctx.reset(token)

    try:
        loop.run_until_complete(runner())
    finally:
        try:
            loop.run_until_complete(loop.shutdown_asyncgens())
        except Exception:
            pass
        loop.close()


async def _apply_worker_body(interp, name, definition, args):
    from .async_evaluator import apply_verb_body_async

    worker_def = VerbDefinition(name, definition.params, definition.body, interp.env)
    worker_def.slots = definition.slots
    worker_def.is_async = True
    return await apply_verb_body_async(interp, name, worker_def, args, 0, 0)


def start_worker_task(interp, name, definition, args, line, column):
    copied_args = [copy_worker_value(a) for a in args]
    cwd = interp.env.get_cwd()
    main_loop = asyncio.get_running_loop()

    async def execute(ctx):
        result_future = concurrent.futures.Future()
        holder = {"ready": threading.Event(), "loop": None, "ctx": None}

        async def handle_main_request(body_ast, snapshot):
            from .async_evaluator import exec_block_async

            root_env = interp.env.root()
            request_env = root_env
            if snapshot:
                request_env = Environment(root_env)
                for var_name, value in snapshot:
                    try:
                        request_env.define(var_name, copy_worker_value(value))
                    except Exception:
                        pass
            main_interp = interp._child(request_env)
            main_interp.output_buffer = interp.output_buffer
            try:
                result = await exec_block_async(main_interp, body_ast)
            except ReturnSignal as sig:
                result = sig.value
            return result

        thread = threading.Thread(
            target=_run_worker,
            args=(interp, name, definition, copied_args, cwd, result_future, main_loop, handle_main_request, holder),
            daemon=True,
            name=f"prose-worker-{name}",
        )
        thread.start()
        wrapped = asyncio.wrap_future(result_future)
        cancel_waiter = asyncio.create_task(ctx.cancel_event.wait())
        try:
            done, _ = await asyncio.wait({wrapped, cancel_waiter}, return_when=asyncio.FIRST_COMPLETED)
            if cancel_waiter in done and wrapped not in done:
                holder["ready"].wait(timeout=1.0)
                loop = holder.get("loop")
                worker_ctx = holder.get("ctx")
                if loop is not None and worker_ctx is not None and not loop.is_closed():
                    try:
                        loop.call_soon_threadsafe(worker_ctx.cancel)
                    except Exception:
                        pass
                if not wrapped.done():
                    try:
                        wrapped.cancel()
                    except Exception:
                        pass
                raise CancelledError(f'Worker "{name}" was cancelled')
            try:
                return wrapped.result()
            except asyncio.CancelledError:
                raise CancelledError(f'Worker "{name}" was cancelled')
            except ProseError:
                raise
            except Exception as exc:
                raise RuntimeError(f'Worker "{name}" failed: {exc}', line, column)
        finally:
            if not cancel_waiter.done():
                cancel_waiter.cancel()
            try:
                await cancel_waiter
            except BaseException:
                pass

    return create_task(interp, execute, f"worker:{name}")
