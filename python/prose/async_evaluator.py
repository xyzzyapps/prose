"""Async evaluator for Prose tasks, timers, events, and structured scopes."""

import asyncio
import inspect

from . import ast_nodes as AST
from .async_runtime import (
    TaskContext,
    _sync_task_value_state,
    assert_main_thread,
    await_value,
    cancel_handle,
    contains_async,
    create_closure_value,
    create_scope,
    create_task,
    create_timer,
    current_context,
    delay,
    get_event_listeners,
    get_runtime,
    subscribe_event,
    throw_if_cancelled,
)
from .environment import Environment, VerbDefinition
from .errors import CancelledError, NameError, ProseError, RuntimeError, TypeError as ProseTypeError, ThreadAffinityError
from .interpreter import (
    apply_binary_values,
    apply_verb,
    arg_matches_type,
    call_verb,
    finish_verb_result,
    implied_value,
    no_overload_error,
    select_overload,
    should_map_over_list,
    try_select_overload,
)
from .signals import BreakSignal, ContinueSignal, GotoSignal, ReturnSignal
from .values import (
    NULL,
    DictionaryValue,
    EntityValue,
    FunctionValue,
    ListValue,
    NumberValue,
    TextValue,
)


def is_control_signal(exc):
    return isinstance(exc, (ReturnSignal, BreakSignal, ContinueSignal, GotoSignal))


def resolve_callee_defs(interp, verb_name, line, column):
    local = interp.env.lookup(verb_name)
    if isinstance(local, FunctionValue):
        if local.defs and len(local.defs) > 1:
            return local.name, local.defs
        if local.def_ is not None:
            return local.name, [local.def_]
        local_defs = interp.env.lookup_verb_defs(local.name)
        if local_defs:
            return local.name, local_defs
        raise NameError(f'Verb "{local.name}" is not defined', line, column)
    if local is not None:
        raise ProseTypeError(f'"{verb_name}" is not a function', line, column)
    definitions = interp.env.lookup_verb_defs(verb_name)
    if not definitions:
        raise NameError(f'Verb "{verb_name}" is not defined', line, column)
    return verb_name, definitions


async def eval_async(interp, expr):
    if expr is None:
        return NULL
    if not contains_async(expr):
        return interp.evaluate(expr)
    interp._tick(expr)
    if isinstance(expr, AST.AwaitExpr):
        value = await eval_async(interp, expr.expression)
        return await await_value(interp, value)
    if isinstance(expr, AST.StartExpr):
        async def run():
            value = await eval_async(interp, expr.expression)
            return await await_value(interp, value)

        return create_task(interp, run, "start")
    if isinstance(expr, AST.ClosureExpr):
        return create_closure_value(interp, expr)
    if isinstance(expr, AST.ScheduleExpr):
        seconds_val = await eval_async(interp, expr.seconds_expr)
        seconds = interp.to_number(seconds_val)

        async def timer_callback():
            timer_interp = interp._child(interp.env)
            timer_interp.output_buffer = interp.output_buffer
            try:
                await exec_block_async(timer_interp, expr.body)
            except ReturnSignal as sig:
                return sig.value

        return create_timer(interp, seconds, expr.repeated, timer_callback)
    if isinstance(expr, AST.ListenExpr):
        assert_main_thread(interp, "listen", expr.line, expr.column)
        params = [s["type"] for s in expr.slots]
        definition = VerbDefinition("given", params, expr.body, interp.env)
        definition.slots = expr.slots
        definition.loose_slots = True
        definition.is_async = contains_async(expr.body)
        return subscribe_event(interp, expr.event_name, definition)
    if isinstance(expr, AST.OnMainThreadExpr):
        runtime = get_runtime(interp.env)
        if runtime.get("is_worker"):
            bridge = runtime.get("on_main_thread")
            if bridge is None:
                raise ThreadAffinityError("on main thread requires a host main-thread bridge", expr.line, expr.column)
            result = bridge(expr.body, expr.line, expr.column, interp.env)
            if inspect.isawaitable(result):
                return await result
            return result
        try:
            return await exec_block_async(interp, expr.body)
        except ReturnSignal as sig:
            return sig.value
    if isinstance(expr, AST.CallExpr):
        args = []
        for arg in expr.args:
            args.append(await eval_async(interp, arg))
        return await invoke_callee_async(interp, expr.verb_name, args, expr.line, expr.column)
    if isinstance(expr, AST.BinaryOpExpr):
        left = await eval_async(interp, expr.left)
        right = await eval_async(interp, expr.right)
        return apply_binary_values(interp, expr.op, left, right, expr.line, expr.column)
    if isinstance(expr, AST.LogicalExpr):
        left = await eval_async(interp, expr.left)
        left_truthy = interp.is_truthy(left)
        if expr.op == "and":
            if not left_truthy:
                return NumberValue(0)
            right = await eval_async(interp, expr.right)
            return NumberValue(1 if interp.is_truthy(right) else 0)
        if left_truthy:
            return NumberValue(1)
        right = await eval_async(interp, expr.right)
        return NumberValue(1 if interp.is_truthy(right) else 0)
    if isinstance(expr, AST.UnaryExpr):
        value = await eval_async(interp, expr.operand)
        if expr.op == "not":
            return NumberValue(0 if interp.is_truthy(value) else 1)
        raise RuntimeError(f"Unknown unary op {expr.op}", expr.line, expr.column)
    if isinstance(expr, AST.FilterExpr):
        source = await eval_async(interp, expr.source_expr)
        if not isinstance(source, ListValue):
            raise RuntimeError("Filter requires a List", expr.line, expr.column)
        result = ListValue()
        d = interp.env.get_discourse()
        for item in source.items:
            interp.env.define("each", item)
            d.loop_item = item
            cond = await eval_async(interp, expr.condition)
            if interp.is_truthy(cond):
                result.push(item)
        return result
    if isinstance(expr, AST.ThenExpr):
        left = await eval_async(interp, expr.left)
        args = [left]
        for arg in expr.args:
            args.append(await eval_async(interp, arg))
        return await invoke_callee_async(interp, expr.verb_name, args, expr.line, expr.column)
    if isinstance(expr, AST.InfixVerbExpr):
        left = await eval_async(interp, expr.left)
        right = await eval_async(interp, expr.right)
        return await invoke_callee_async(interp, expr.verb_name, [left, right], expr.line, expr.column)
    if isinstance(expr, AST.IndexExpr):
        obj = await eval_async(interp, expr.object_expr)
        idx_val = await eval_async(interp, expr.index_expr)
        if isinstance(obj, ListValue):
            i = int(interp.to_number(idx_val))
            if i < 0:
                i = len(obj.items) + i
            if i < 0 or i >= len(obj.items):
                raise RuntimeError(f"Index {interp.stringify(idx_val)} out of range", expr.line, expr.column)
            return obj.items[i]
        if isinstance(obj, TextValue):
            i = int(interp.to_number(idx_val))
            if i < 0:
                i = len(obj.value) + i
            if i < 0 or i >= len(obj.value):
                raise RuntimeError("Index out of range", expr.line, expr.column)
            return TextValue(obj.value[i])
        if isinstance(obj, DictionaryValue):
            v = obj.get(interp.stringify(idx_val))
            return v if v is not None else TextValue("")
        raise ProseTypeError("Cannot index this value", expr.line, expr.column)
    if isinstance(expr, AST.FieldAccessExpr):
        obj = await eval_async(interp, expr.object_expr)
        from .discourse import get_property

        val = get_property(obj, expr.field)
        if val is None:
            raise NameError(f'No field "{expr.field}"', expr.line, expr.column)
        interp._mention_value(val)
        return val
    if isinstance(expr, AST.OfPropertyExpr):
        obj = await eval_async(interp, expr.object_expr)
        from .discourse import get_property

        val = get_property(obj, expr.property)
        if val is None:
            raise NameError(f'Property "{expr.property}" does not exist', expr.line, expr.column)
        interp._mention_value(val)
        return val
    if isinstance(expr, AST.PropertyAccessExpr):
        from .discourse import get_property

        entity = interp._resolve_name(expr.entity, expr.line, expr.column)
        val = get_property(entity, expr.property)
        if val is None:
            raise NameError(
                f'Property "{expr.property}" does not exist on {expr.entity}', expr.line, expr.column
            )
        interp._mention_value(val)
        return val
    if isinstance(expr, AST.DictLiteralExpr):
        d = DictionaryValue()
        for pair in expr.pairs:
            d.set(pair["key"], await eval_async(interp, pair["value"]))
        interp.env.get_discourse().register_entity(d)
        interp._mention_value(d)
        return d
    return interp.evaluate(expr)


async def eval_args_async(interp, arg_exprs):
    out = []
    for arg in arg_exprs:
        out.append(await eval_async(interp, arg))
    return out


async def invoke_resolved_async(interp, name, definition, args, line, column):
    throw_if_cancelled()
    if definition.is_worker:
        return interp._start_worker_task(name, definition, args, line, column)
    if definition.native:
        result = apply_verb(interp, name, definition, args, line, column)
        if inspect.isawaitable(result):
            result = await result
        return result
    if definition.is_async or contains_async(definition.body):
        async def run():
            return await apply_verb_body_async(interp, name, definition, args, line, column)

        return create_task(interp, run, name)
    return apply_verb(interp, name, definition, args, line, column)


async def invoke_verb_defs_async(interp, name, definitions, args, line, column):
    """Invoke an overload set asynchronously, mapping lists item-by-item."""
    if len(definitions) == 1:
        return await invoke_resolved_async(interp, name, definitions[0], args, line, column)
    definition = try_select_overload(interp, name, definitions, args, line, column)
    if definition is not None:
        return await invoke_resolved_async(interp, name, definition, args, line, column)
    if args and isinstance(args[0], ListValue):
        rest = args[1:]
        out = ListValue()
        for item in args[0].items:
            item_args = [item] + rest
            item_def = select_overload(interp, name, definitions, item_args, line, column)
            out.push(await invoke_resolved_async(interp, name, item_def, item_args, line, column))
        finish_verb_result(interp, name, out)
        return out
    raise no_overload_error(name, definitions, args, line, column)


async def invoke_callee_async(interp, verb_name, args, line, column):
    name, definitions = resolve_callee_defs(interp, verb_name, line, column)
    return await invoke_verb_defs_async(interp, name, definitions, args, line, column)


async def apply_verb_body_async(interp, verb_name, definition, args, line, column, options=None):
    options = options or {}
    if options.get("noMap") is not True and should_map_over_list(definition, args):
        rest = args[1:]
        out = ListValue()
        for item in args[0].items:
            out.push(await apply_verb_body_async(interp, verb_name, definition, [item] + rest, line, column, options))
        finish_verb_result(interp, verb_name, out)
        return out
    verb_env = Environment(definition.closure)
    slots = definition.slots if definition.slots else [
        {"role": None, "type": p} for p in definition.params
    ]
    if not slots:
        if args:
            interp._mention_value(args[0])
    elif len(args) < len(slots):
        types = ", ".join(s["type"] for s in slots)
        raise ProseTypeError(f'Verb "{verb_name}" expects {types}', line, column)
    for i, slot in enumerate(slots):
        arg = args[i] if i < len(args) else NULL
        if not options.get("looseSlots") and not arg_matches_type(interp, arg, slot["type"]):
            got = arg.type_name() if arg is not None else "nothing"
            raise ProseTypeError(f'Verb "{verb_name}" expected a {slot["type"]}, got {got}', line, column)
        if slot["type"] not in verb_env.variables:
            verb_env.define(slot["type"], arg)
        if slot.get("role"):
            verb_env.define(slot["role"], arg)
            verb_env.define(f'{slot["role"]} {slot["type"]}', arg)
        interp.env.get_discourse().register_entity(arg, slot["type"])
    verb_interp = interp._child(verb_env)
    verb_interp.output_buffer = interp.output_buffer
    try:
        await exec_block_async(verb_interp, definition.body)
    except ReturnSignal as sig:
        finish_verb_result(interp, verb_name, sig.value)
        return sig.value
    if not slots:
        last = implied_value(interp)
        if last:
            finish_verb_result(interp, verb_name, last)
            return last
    return NULL


async def call_verb_async(interp, verb_name, arg_exprs, line, column, implied=None):
    args = await eval_args_async(interp, arg_exprs)
    if implied is not None:
        args = [implied] + args
    elif not args:
        last = implied_value(interp)
        if last:
            args = [last]
    return await invoke_callee_async(interp, verb_name, args, line, column)


def emit_event_async(interp, event_name, payload, line, column):
    async def run():
        listeners = get_event_listeners(interp.env, event_name)
        count = 0
        for rec in listeners:
            if not rec["active"]:
                continue
            count += 1
            definition = rec["def"]
            slots = definition.slots or []
            args = []
            if slots:
                if len(slots) == 1:
                    args = [payload if payload is not None else NULL]
                elif isinstance(payload, ListValue):
                    args = payload.items[: len(slots)]
                    while len(args) < len(slots):
                        args.append(NULL)
                else:
                    args = [payload if payload is not None else NULL]
                    while len(args) < len(slots):
                        args.append(NULL)

            async def handler():
                return await apply_verb_body_async(
                    interp, "listen-handler", definition, args, line, column,
                    {"looseSlots": True, "noMap": True},
                )

            handler_task = create_task(interp, handler, "listen-handler")
            await await_value(interp, handler_task)
        return NumberValue(count)

    return create_task(interp, run, "emit-event")


async def exec_async(interp, stmt):
    if stmt is None:
        return NULL
    if not contains_async(stmt):
        return interp.execute(stmt)
    interp._tick(stmt)
    if interp.debug:
        interp._trace(stmt)
    if isinstance(stmt, AST.WaitStmt):
        seconds_val = await eval_async(interp, stmt.seconds_expr)
        await delay(interp.to_number(seconds_val))
        return NULL
    if isinstance(stmt, AST.TogetherStmt):
        ctx = current_context()
        prev_scope = ctx.scope if ctx else None
        scope = create_scope(prev_scope)
        if ctx:
            ctx.scope = scope
        result = None
        error = None
        try:
            result = await exec_block_async(interp, stmt.body)
        except BaseException as exc:
            error = exc
        if error is not None or (ctx and ctx.cancelled):
            for task in list(scope["pending"]):
                task.cancel()
        try:
            while scope["pending"]:
                pending = [t for t in list(scope["pending"]) if t.task is not None]
                if not pending:
                    await asyncio.sleep(0)
                    break
                await asyncio.wait([t.task for t in pending], return_when=asyncio.FIRST_COMPLETED)
                await asyncio.sleep(0)
                if error is None:
                    for task in list(scope["settled"]) + list(scope["pending"]):
                        if task.task is not None and task.task.done():
                            _sync_task_value_state(task)
                        if (
                            task.state == "failed"
                            and not task.handled
                            and not getattr(task, "reported", False)
                        ):
                            task.reported = True
                            error = task.error
                            for other in list(scope["pending"]):
                                other.cancel()
                            break
            if error is None and ctx and ctx.cancelled:
                error = CancelledError("Task was cancelled")
        finally:
            if ctx:
                ctx.scope = prev_scope
        if error is not None:
            raise error
        return result if result is not None else NULL
    if isinstance(stmt, AST.PrintStmt):
        assert_main_thread(interp, "print", stmt.line, stmt.column)
        value = await eval_async(interp, stmt.expression)
        text = interp.stringify(value)
        interp._output(text)
        return TextValue(text)
    if isinstance(stmt, AST.ResultStmt):
        value = await eval_async(interp, stmt.value)
        raise ReturnSignal(value)
    if isinstance(stmt, AST.ExpressionStmt):
        return await eval_async(interp, stmt.expression)
    if isinstance(stmt, AST.VerbCall):
        return await call_verb_async(interp, stmt.verb_name, stmt.args, stmt.line, stmt.column)
    if isinstance(stmt, AST.MutationStmt):
        return await exec_mutation_async(interp, stmt)
    if isinstance(stmt, AST.IfStmt):
        if interp.is_truthy(await eval_async(interp, stmt.condition)):
            await exec_block_async(interp, stmt.then_block)
            return NULL
        for elif_ in stmt.else_ifs:
            if interp.is_truthy(await eval_async(interp, elif_["condition"])):
                await exec_block_async(interp, elif_["body"])
                return NULL
        if stmt.else_block:
            await exec_block_async(interp, stmt.else_block)
        return NULL
    if isinstance(stmt, AST.WhileStmt):
        iterations = 0
        while interp.is_truthy(await eval_async(interp, stmt.condition)):
            iterations += 1
            if iterations > 10000:
                raise RuntimeError("While loop exceeded maximum iterations", stmt.line, stmt.column)
            try:
                await exec_block_async(interp, stmt.body)
            except ContinueSignal:
                continue
            except BreakSignal:
                break
        return NULL
    if isinstance(stmt, AST.ForEveryStmt):
        collection = interp.env.lookup(stmt.collection_name)
        if not isinstance(collection, ListValue):
            raise ProseTypeError(f'"{stmt.collection_name}" is not a List', stmt.line, stmt.column)
        d = interp.env.get_discourse()
        d.mention_collection(collection)
        for item in collection.items:
            interp.env.define(stmt.iterator_var, item)
            interp.env.define("each", item)
            d.loop_item = item
            d.it = item
            try:
                await exec_block_async(interp, stmt.body)
            except ContinueSignal:
                continue
            except BreakSignal:
                break
        d.loop_item = None
        return NULL
    if isinstance(stmt, AST.RangeForStmt):
        start = interp.to_number(await eval_async(interp, stmt.from_expr))
        end = interp.to_number(await eval_async(interp, stmt.to_expr))
        i = start
        while i <= end:
            interp.env.define("each", NumberValue(i))
            try:
                await exec_block_async(interp, stmt.body)
            except ContinueSignal:
                i += 1
                continue
            except BreakSignal:
                break
            i += 1
        return NULL
    if isinstance(stmt, AST.TryStmt):
        result = None
        error = None
        try:
            result = await exec_block_async(interp, stmt.try_block)
        except Exception as exc:
            if is_control_signal(exc):
                error = exc
            else:
                if stmt.error_var:
                    msg = str(exc) if isinstance(exc, ProseError) else getattr(exc, "message", str(exc))
                    interp.env.define(stmt.error_var, TextValue(msg))
                catch_env = interp.env.push_scope()
                if stmt.error_var:
                    msg = str(exc) if isinstance(exc, ProseError) else getattr(exc, "message", str(exc))
                    catch_env.define(stmt.error_var, TextValue(msg))
                catch_interp = interp._child(catch_env)
                catch_interp.output_buffer = interp.output_buffer
                try:
                    await exec_block_async(catch_interp, stmt.catch_block)
                except Exception as ce:
                    error = ce
        if stmt.finally_block:
            try:
                await exec_block_async(interp, stmt.finally_block)
            except Exception as fe:
                error = fe
        if error is not None:
            raise error
        return result if result is not None else NULL
    if isinstance(stmt, AST.SequenceStmt):
        return await exec_block_async(interp, stmt.statements)
    if isinstance(stmt, AST.VerbDefinition):
        return interp.execute(stmt)
    if isinstance(stmt, AST.KeepStmt):
        source = await eval_async(interp, stmt.source_expr)
        if not isinstance(source, ListValue):
            raise RuntimeError("keep requires a List", stmt.line, stmt.column)
        kept = ListValue()
        dropped = ListValue()
        d = interp.env.get_discourse()
        for item in source.items:
            interp.env.define("each", item)
            d.loop_item = item
            cond = await eval_async(interp, stmt.condition)
            if interp.is_truthy(cond):
                kept.push(item)
            else:
                dropped.push(item)
        d.loop_item = None
        d.those = kept
        d.others = dropped
        d.mention_collection(kept)
        return kept
    if isinstance(stmt, AST.WithStmt):
        target = await eval_async(interp, stmt.target_expr)
        d = interp.env.get_discourse()
        d.mention_path(interp.stringify(target))
        d.it = target
        await exec_block_async(interp, stmt.body)
        return target
    if isinstance(stmt, AST.AliasStmt):
        target = await eval_async(interp, stmt.target_expr)
        phrase = " ".join(stmt.alias_words)
        interp.env.get_discourse().register_entity(target)
        interp.env.get_discourse().alias(phrase, target)
        interp.env.define(phrase, target)
        interp.env.get_discourse().it = target
        return target
    if isinstance(stmt, AST.DictionarySetStmt):
        d = interp.env.lookup(stmt.dict_name)
        if not isinstance(d, DictionaryValue):
            raise NameError(f'Dictionary "{stmt.dict_name}" does not exist', stmt.line, stmt.column)
        key = interp.stringify(await eval_async(interp, stmt.key))
        value = await eval_async(interp, stmt.value)
        previous = d.get(key)
        d.set(key, value)
        if not interp._values_equal(previous, value):
            interp.env.fire_watchers(stmt.dict_name, key, d, value, interp)
        return value
    if isinstance(stmt, AST.ListAddStmt):
        lst = interp.env.lookup(stmt.list_name)
        if lst is None:
            lst = ListValue()
            interp.env.define(stmt.list_name, lst)
        if not isinstance(lst, ListValue):
            raise ProseTypeError(f'"{stmt.list_name}" is not a List', stmt.line, stmt.column)
        for item_expr in stmt.items:
            lst.push(await eval_async(interp, item_expr))
        interp.env.get_discourse().name_collection(stmt.list_name, lst)
        return lst
    if isinstance(stmt, AST.QueryStmt):
        collection = interp.env.lookup(stmt.collection)
        if not isinstance(collection, ListValue):
            raise ProseTypeError(f'"{stmt.collection}" is not a List', stmt.line, stmt.column)
        target = interp.stringify(await eval_async(interp, stmt.value))
        results = ListValue()
        for item in collection.items:
            if isinstance(item, EntityValue) and item.blueprint == stmt.type_name:
                prop_val = item.get(stmt.property)
                if prop_val is not None and interp.stringify(prop_val) == target:
                    results.push(item)
        interp.env.define(f"query_result_{stmt.type_name}", results)
        return results
    if isinstance(stmt, AST.UsingStmt):
        lit = AST.LiteralExpr("text", stmt.dsl_text, stmt.line, stmt.column)
        return await call_verb_async(interp, stmt.verb_name, [lit], stmt.line, stmt.column)
    return interp.execute(stmt)


async def exec_block_async(interp, statements):
    result = NULL
    for stmt in statements or []:
        if stmt is None:
            continue
        result = await exec_async(interp, stmt)
    return result


async def exec_mutation_async(interp, stmt):
    operand = await eval_async(interp, stmt.value)
    if stmt.operation == "set":
        interp._mention_value(operand)
        if stmt.index_expr is not None:
            lst = interp.env.lookup(stmt.target)
            if not isinstance(lst, ListValue):
                raise ProseTypeError(f'"{stmt.target}" is not a List', stmt.line, stmt.column)
            idx_val = await eval_async(interp, stmt.index_expr)
            i = int(interp.to_number(idx_val))
            idx = len(lst.items) + i if i < 0 else i
            if idx < 0 or idx >= len(lst.items):
                raise RuntimeError(f"Index {i} out of range", stmt.line, stmt.column)
            previous = lst.items[idx]
            lst.items[idx] = operand
            if not interp._values_equal(previous, operand):
                interp.env.fire_var_watchers(stmt.target, lst, interp)
            return operand
        if isinstance(operand, (DictionaryValue, EntityValue)):
            interp.env.get_discourse().register_entity(operand, None if stmt.entity else stmt.target)
        if stmt.entity:
            from .discourse import get_property, set_property

            entity = interp._resolve_name(stmt.entity, stmt.line, stmt.column)
            previous = get_property(entity, stmt.target)
            if not set_property(entity, stmt.target, operand):
                raise ProseTypeError(f'"{stmt.entity}" is not an entity', stmt.line, stmt.column)
            interp.env.get_discourse().register_entity(entity)
            if not interp._values_equal(previous, operand):
                interp.env.fire_watchers(stmt.entity, stmt.target, entity, operand, interp)
        else:
            existing = interp.env.lookup(stmt.target)
            if existing is None:
                interp.env.define(stmt.target, operand)
            else:
                interp.env.set(stmt.target, operand)
            if not interp._values_equal(existing, operand):
                interp.env.fire_var_watchers(stmt.target, operand, interp)
        return operand
    from .discourse import get_property, set_property

    if stmt.entity:
        entity = interp._resolve_name(stmt.entity, stmt.line, stmt.column)
        current_val = get_property(entity, stmt.target)
        if current_val is None:
            raise NameError(
                f'Property "{stmt.target}" not found on {stmt.entity}', stmt.line, stmt.column
            )
    else:
        current_val = interp.env.lookup(stmt.target)
        if current_val is None:
            raise NameError(f'"{stmt.target}" does not exist', stmt.line, stmt.column)
    current_num = interp.to_number(current_val)
    operand_num = interp.to_number(operand)
    new_num = current_num + operand_num if stmt.operation == "increase" else current_num - operand_num
    new_val = NumberValue(new_num)
    interp.env.get_discourse().mention_scalar(new_val)
    if stmt.entity:
        set_property(entity, stmt.target, new_val)
        if current_num != new_num:
            interp.env.fire_watchers(stmt.entity, stmt.target, entity, new_val, interp)
    else:
        interp.env.set(stmt.target, new_val)
        if current_num != new_num:
            interp.env.fire_var_watchers(stmt.target, new_val, interp)
    return new_val
