"""Tree-walking synchronous interpreter for Prose."""

import os
import re
import shutil
import subprocess
import time
import urllib.request
from dataclasses import dataclass

from . import ast_nodes as AST
from .discourse import (
    get_property,
    set_property,
)
from .environment import Environment, VerbDefinition
from .errors import (
    CoreferenceError,
    NameError,
    ProseError,
    RuntimeError,
    SyntaxError as ProseSyntaxError,
    TypeError as ProseTypeError,
)
from .signals import BreakSignal, ContinueSignal, GotoSignal, ReturnSignal
from .values import (
    NULL,
    DictionaryValue,
    EntityValue,
    FunctionValue,
    ListValue,
    NumberValue,
    ReactiveWatcher,
    ShellResultValue,
    SubscriptionValue,
    TaskValue,
    TextValue,
    TimerValue,
)
from .vocabulary import ANAPHOR_WORDS


@dataclass
class Result:
    output: str
    result: object


def js_string(value):
    if value is None:
        return "nothing"
    return str(value)


class Interpreter:
    def __init__(self, environment=None, options=None):
        options = options or {}
        self.env = environment or Environment()
        self.max_steps = options.get("maxSteps", 1_000_000)
        self.debug = options.get("debug") is True
        self.output_buffer = []
        self.label_map = {}
        self.watcher_depth = 0
        self.max_watcher_depth = 100
        self.statements = []
        self.pc = 0
        if not self.env.parent and "say" not in self.env.verbs:
            from .builtins import register_builtins

            register_builtins(self.env, self)

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------
    def interpret(self, program):
        from .async_runtime import contains_async

        if contains_async(program):
            return self.interpret_async(program)
        self.output_buffer = []
        self.label_map.clear()
        self.statements = program.statements
        if not self.env.parent:
            self.env.limits["steps"] = self.max_steps
        self._register_labels()
        self.pc = 0
        while self.pc < len(self.statements):
            stmt = self.statements[self.pc]
            self.pc += 1
            try:
                self.execute(stmt)
            except GotoSignal as sig:
                target = self.label_map.get(sig.label_name)
                if target is None:
                    raise RuntimeError(f'Label "{sig.label_name}" not found', stmt.line, stmt.column)
                self.pc = target
            except ReturnSignal as sig:
                return Result("\n".join(self.output_buffer), sig.value)
        return Result("\n".join(self.output_buffer), NULL)

    async def interpret_async(self, program):
        from .async_runtime import create_root_context, run_in_root_context

        async def run():
            self.output_buffer = []
            self.label_map.clear()
            self.statements = program.statements
            if not self.env.parent:
                self.env.limits["steps"] = self.max_steps
            self._register_labels()
            self.pc = 0
            while self.pc < len(self.statements):
                stmt = self.statements[self.pc]
                self.pc += 1
                try:
                    await self.execute_async(stmt)
                except GotoSignal as sig:
                    target = self.label_map.get(sig.label_name)
                    if target is None:
                        raise RuntimeError(f'Label "{sig.label_name}" not found', stmt.line, stmt.column)
                    self.pc = target
                except ReturnSignal as sig:
                    return Result("\n".join(self.output_buffer), sig.value)
            return Result("\n".join(self.output_buffer), NULL)

        ctx = create_root_context(self)
        return await run_in_root_context(ctx, run)

    def evaluate_async(self, expr):
        from .async_evaluator import eval_async

        return eval_async(self, expr)

    def execute_async(self, stmt):
        from .async_evaluator import exec_async

        return exec_async(self, stmt)

    async def _execute_block_async(self, statements):
        from .async_evaluator import exec_block_async

        return await exec_block_async(self, statements)

    # ------------------------------------------------------------------
    # Evaluation
    # ------------------------------------------------------------------
    def evaluate(self, expr):
        if expr is None:
            return NULL
        self._tick(expr)
        t = type(expr)
        if t is AST.LiteralExpr:
            return self.eval_literal(expr)
        if t is AST.VariableExpr:
            return self.eval_variable(expr)
        if t is AST.PropertyAccessExpr:
            return self.eval_property_access(expr)
        if t is AST.BinaryOpExpr:
            return self.eval_binary_op(expr)
        if t is AST.CallExpr:
            return self.eval_call_expr(expr)
        if t is AST.ClosureExpr:
            from .async_runtime import create_closure_value

            return create_closure_value(self, expr)
        if t is AST.ShellExpr:
            return self.eval_shell_expr(expr)
        if t is AST.LogicalExpr:
            return self.eval_logical(expr)
        if t is AST.FilterExpr:
            return self.eval_filter(expr)
        if t is AST.CorefExpr:
            return self.eval_coref(expr)
        if t is AST.OfPropertyExpr:
            return self.eval_of_property(expr)
        if t is AST.DictLiteralExpr:
            return self.eval_dict_literal(expr)
        if t is AST.ThenExpr:
            return self.eval_then(expr)
        if t is AST.InfixVerbExpr:
            return self.eval_infix_verb(expr)
        if t is AST.UnaryExpr:
            return self.eval_unary(expr)
        if t is AST.IndexExpr:
            return self.eval_index(expr)
        if t is AST.FieldAccessExpr:
            return self.eval_field(expr)
        raise RuntimeError(f"Unknown expression type: {t.__name__}", expr.line, expr.column)

    def eval_literal(self, expr):
        from .vocabulary import ANAPHOR_WORDS

        if expr.value_type == "number":
            n = NumberValue(expr.raw_value)
            self.env.get_discourse().mention_scalar(n)
            return n
        if expr.value_type in ("text", "heredoc", "braceblock"):
            return TextValue(expr.raw_value)
        if expr.value_type == "interpolated":
            import json

            try:
                segments = json.loads(expr.raw_value)
            except Exception:
                return TextValue(expr.raw_value)
            out = ""
            for seg in segments:
                if seg.get("t") == "text":
                    out += seg.get("v", "")
                else:
                    name = seg.get("n", "")
                    val = None
                    if name.lower() in ANAPHOR_WORDS:
                        try:
                            val = self.env.get_discourse().resolve_anaphor(
                                name, 0, 0, self.env.get_cwd()
                            )
                        except Exception:
                            val = None
                    if not val:
                        val = self.env.lookup(name)
                    out += self.stringify(val) if val else ""
            return TextValue(out)
        return TextValue(expr.raw_value)

    def eval_variable(self, expr):
        if expr.name.lower() in ANAPHOR_WORDS:
            return self.env.get_discourse().resolve_anaphor(
                expr.name, expr.line, expr.column, self.env.get_cwd()
            )
        val = self.env.lookup(expr.name)
        if val is None:
            definitions = self.env.lookup_verb_defs(expr.name)
            if definitions:
                return FunctionValue(
                    expr.name,
                    definitions[0] if len(definitions) == 1 else None,
                    definitions if len(definitions) > 1 else None,
                )
            try:
                return self.env.get_discourse().resolve_phrase(
                    expr.name.split(), expr.line, expr.column
                )
            except CoreferenceError:
                raise NameError(f'Variable "{expr.name}" does not exist', expr.line, expr.column)
        self._mention_value(val)
        return val

    def eval_coref(self, expr):
        d = self.env.get_discourse()
        if expr.kind == "phrase":
            local = self.env.lookup(" ".join(expr.words))
            if local is not None:
                return local
            v = d.resolve_phrase(expr.words, expr.line, expr.column)
            self._mention_value(v)
            return v
        if expr.kind == "role":
            joined = " ".join(expr.words)
            v = self.env.lookup(joined) or self.env.lookup(expr.words[0])
            if v is None:
                v = d.resolve_phrase(expr.words, expr.line, expr.column)
            return v
        if expr.kind == "number" and expr.words == ["number"]:
            slot = self.env.lookup("number")
            if slot is not None:
                return slot
        return d.resolve_anaphor(expr.kind, expr.line, expr.column, self.env.get_cwd())

    def eval_property_access(self, expr):
        entity = self._resolve_name(expr.entity, expr.line, expr.column)
        val = get_property(entity, expr.property)
        if val is None:
            raise NameError(
                f'Property "{expr.property}" does not exist on {expr.entity}', expr.line, expr.column
            )
        self._mention_value(val)
        return val

    def eval_of_property(self, expr):
        obj = self.evaluate(expr.object_expr)
        val = get_property(obj, expr.property)
        if val is None:
            raise NameError(f'Property "{expr.property}" does not exist', expr.line, expr.column)
        self._mention_value(val)
        return val

    def eval_dict_literal(self, expr):
        d = DictionaryValue()
        for pair in expr.pairs:
            d.set(pair["key"], self.evaluate(pair["value"]))
        self.env.get_discourse().register_entity(d)
        self._mention_value(d)
        return d

    def eval_field(self, expr):
        obj = self.evaluate(expr.object_expr)
        val = get_property(obj, expr.field)
        if val is None:
            raise NameError(f'No field "{expr.field}"', expr.line, expr.column)
        self._mention_value(val)
        return val

    def eval_index(self, expr):
        obj = self.evaluate(expr.object_expr)
        idx_val = self.evaluate(expr.index_expr)
        if isinstance(obj, ListValue):
            i = int(self.to_number(idx_val))
            if i < 0:
                i = len(obj.items) + i
            if i < 0 or i >= len(obj.items):
                raise RuntimeError(
                    f"Index {self.stringify(idx_val)} out of range", expr.line, expr.column
                )
            return obj.items[i]
        if isinstance(obj, TextValue):
            i = int(self.to_number(idx_val))
            if i < 0:
                i = len(obj.value) + i
            if i < 0 or i >= len(obj.value):
                raise RuntimeError("Index out of range", expr.line, expr.column)
            return TextValue(obj.value[i])
        if isinstance(obj, DictionaryValue):
            v = obj.get(self.stringify(idx_val))
            return v if v is not None else TextValue("")
        raise ProseTypeError("Cannot index this value", expr.line, expr.column)

    def eval_binary_op(self, expr):
        left = self.evaluate(expr.left)
        right = self.evaluate(expr.right)
        return apply_binary_values(self, expr.op, left, right, expr.line, expr.column)

    def eval_logical(self, expr):
        left = self.evaluate(expr.left)
        left_truthy = self.is_truthy(left)
        if expr.op == "and":
            if not left_truthy:
                return NumberValue(0)
            right = self.evaluate(expr.right)
            return NumberValue(1 if self.is_truthy(right) else 0)
        if left_truthy:
            return NumberValue(1)
        right = self.evaluate(expr.right)
        return NumberValue(1 if self.is_truthy(right) else 0)

    def eval_unary(self, expr):
        v = self.evaluate(expr.operand)
        if expr.op == "not":
            return NumberValue(0 if self.is_truthy(v) else 1)
        raise RuntimeError(f"Unknown unary op {expr.op}", expr.line, expr.column)

    def eval_filter(self, expr):
        source = self.evaluate(expr.source_expr)
        if not isinstance(source, ListValue):
            raise RuntimeError("Filter requires a List", expr.line, expr.column)
        result = ListValue()
        d = self.env.get_discourse()
        for item in source.items:
            self.env.define("each", item)
            d.loop_item = item
            cond = self.evaluate(expr.condition)
            if self.is_truthy(cond):
                result.push(item)
        return result

    def eval_then(self, expr):
        left = self.evaluate(expr.left)
        return call_verb(self, expr.verb_name, expr.args, expr.line, expr.column, left)

    def eval_infix_verb(self, expr):
        return call_verb(self, expr.verb_name, [expr.left, expr.right], expr.line, expr.column)

    def eval_call_expr(self, expr):
        local = self.env.lookup(expr.verb_name)
        if isinstance(local, FunctionValue):
            args = [self.evaluate(e) for e in expr.args]
            return invoke_function_value(self, local, args, expr.line, expr.column)
        if local is not None:
            raise ProseTypeError(f'"{expr.verb_name}" is not a function', expr.line, expr.column)
        return self._call_verb(expr.verb_name, expr.args, expr.line, expr.column)

    def eval_shell_expr(self, expr):
        cmd_value = self.evaluate(expr.command_expr)
        result = run_shell_command(self, self.stringify(cmd_value))
        return TextValue(result.stdout.rstrip())

    # ------------------------------------------------------------------
    # Statement execution
    # ------------------------------------------------------------------
    def execute(self, stmt):
        if stmt is None:
            return NULL
        self._tick(stmt)
        if self.debug:
            self._trace(stmt)
        t = type(stmt)
        if t is AST.VariableDeclaration:
            return self._exec_variable_decl(stmt)
        if t is AST.PrintStmt:
            return self._exec_print(stmt)
        if t is AST.IfStmt:
            return self._exec_if(stmt)
        if t is AST.WhileStmt:
            return self._exec_while(stmt)
        if t is AST.ForEveryStmt:
            return self._exec_for_every(stmt)
        if t is AST.VerbDefinition:
            return self._exec_verb_def(stmt)
        if t is AST.VerbCall:
            return self._call_verb(stmt.verb_name, stmt.args, stmt.line, stmt.column)
        if t is AST.LabelStmt:
            return NULL
        if t is AST.JumpStmt:
            raise GotoSignal(stmt.label_name)
        if t is AST.ExecuteStmt:
            return self._exec_execute(stmt)
        if t is AST.DictionarySetStmt:
            return self._exec_dictionary_set(stmt)
        if t is AST.ListAddStmt:
            return self._exec_list_add(stmt)
        if t is AST.QueryStmt:
            return self._exec_query(stmt)
        if t is AST.WheneverStmt:
            return self._exec_whenever(stmt)
        if t is AST.MutationStmt:
            return self._exec_mutation(stmt)
        if t is AST.ResultStmt:
            raise ReturnSignal(self.evaluate(stmt.value))
        if t is AST.ExpressionStmt:
            return self.evaluate(stmt.expression)
        if t is AST.UsingStmt:
            lit = AST.LiteralExpr("text", stmt.dsl_text, stmt.line, stmt.column)
            return self._call_verb(stmt.verb_name, [lit], stmt.line, stmt.column)
        if t is AST.ShellStmt:
            return self._exec_shell_stmt(stmt)
        if t is AST.TryStmt:
            return self._exec_try(stmt)
        if t is AST.ReadFileStmt:
            return self._exec_read_file(stmt)
        if t is AST.WriteFileStmt:
            return self._exec_write_file(stmt)
        if t is AST.RangeForStmt:
            return self._exec_range_for(stmt)
        if t is AST.PipeShellStmt:
            return self._exec_pipe_shell(stmt)
        if t is AST.IncludeStmt:
            return self._exec_include(stmt)
        if t is AST.AfterStmt:
            return self._exec_after(stmt)
        if t is AST.EveryStmt:
            return self._exec_every(stmt)
        if t is AST.DeleteFileStmt:
            return self._exec_delete_file(stmt)
        if t is AST.MkdirStmt:
            return self._exec_mkdir(stmt)
        if t is AST.ChdirStmt:
            return self._exec_chdir(stmt)
        if t is AST.CopyFileStmt:
            return self._exec_copy_file(stmt)
        if t is AST.RenameFileStmt:
            return self._exec_rename_file(stmt)
        if t is AST.TouchFileStmt:
            return self._exec_touch_file(stmt)
        if t is AST.AppendFileStmt:
            return self._exec_append_file(stmt)
        if t is AST.AliasStmt:
            return self._exec_alias(stmt)
        if t is AST.KeepStmt:
            return run_keep(self, stmt.source_expr, stmt.condition, stmt.line, stmt.column)
        if t is AST.WithStmt:
            return self._exec_with(stmt)
        if t is AST.NopStmt:
            return NULL
        if t is AST.BreakStmt:
            raise BreakSignal()
        if t is AST.ContinueStmt:
            raise ContinueSignal()
        if t is AST.SequenceStmt:
            for s in stmt.statements:
                self.execute(s)
            return NULL
        raise RuntimeError(f"Unknown statement type: {t.__name__}", stmt.line, stmt.column)

    def _exec_variable_decl(self, stmt):
        if stmt.type_name == "number":
            val = NumberValue(0)
        elif stmt.type_name == "text":
            val = TextValue("")
        elif stmt.type_name == "list":
            val = ListValue()
        elif stmt.type_name == "dictionary":
            val = DictionaryValue()
        else:
            val = EntityValue(stmt.type_name, stmt.var_name)
        if stmt.heredoc_value is not None:
            val = self.evaluate(stmt.heredoc_value)
        self.env.define(stmt.var_name, val)
        if isinstance(val, ListValue):
            self.env.get_discourse().name_collection(stmt.var_name, val)
        return val

    def _exec_print(self, stmt):
        from .async_runtime import assert_main_thread

        assert_main_thread(self, "print", stmt.line, stmt.column)
        value = self.evaluate(stmt.expression)
        text = self.stringify(value)
        self._output(text)
        return TextValue(text)

    def _exec_verb_def(self, stmt):
        from .async_runtime import contains_async

        definition = VerbDefinition(stmt.name, stmt.params, stmt.body, self.env)
        definition.slots = stmt.slots
        definition.is_async = contains_async(stmt.body)
        definition.is_worker = stmt.is_worker is True
        self.env.define_verb(stmt.name, definition)
        return NULL

    def _exec_dictionary_set(self, stmt):
        d = self.env.lookup(stmt.dict_name)
        if not isinstance(d, DictionaryValue):
            raise NameError(f'Dictionary "{stmt.dict_name}" does not exist', stmt.line, stmt.column)
        key = self.stringify(self.evaluate(stmt.key))
        value = self.evaluate(stmt.value)
        previous = d.get(key)
        d.set(key, value)
        if not self._values_equal(previous, value):
            self.env.fire_watchers(stmt.dict_name, key, d, value, self)
        return value

    def _exec_list_add(self, stmt):
        lst = self.env.lookup(stmt.list_name)
        if lst is None:
            lst = ListValue()
            self.env.define(stmt.list_name, lst)
        if not isinstance(lst, ListValue):
            raise ProseTypeError(f'"{stmt.list_name}" is not a List', stmt.line, stmt.column)
        for item_expr in stmt.items:
            lst.push(self.evaluate(item_expr))
        self.env.get_discourse().name_collection(stmt.list_name, lst)
        return lst

    def _exec_query(self, stmt):
        collection = self.env.lookup(stmt.collection)
        if not isinstance(collection, ListValue):
            raise ProseTypeError(f'"{stmt.collection}" is not a List', stmt.line, stmt.column)
        target = self.stringify(self.evaluate(stmt.value))
        results = ListValue()
        for item in collection.items:
            if isinstance(item, EntityValue) and item.blueprint == stmt.type_name:
                prop_val = item.get(stmt.property)
                if prop_val is not None and self.stringify(prop_val) == target:
                    results.push(item)
        self.env.define(f"query_result_{stmt.type_name}", results)
        return results

    def _exec_mutation(self, stmt):
        operand = self.evaluate(stmt.value)
        if stmt.operation == "set":
            self._mention_value(operand)
            if stmt.index_expr is not None:
                lst = self.env.lookup(stmt.target)
                if not isinstance(lst, ListValue):
                    raise ProseTypeError(f'"{stmt.target}" is not a List', stmt.line, stmt.column)
                i = int(self.to_number(self.evaluate(stmt.index_expr)))
                idx = len(lst.items) + i if i < 0 else i
                if idx < 0 or idx >= len(lst.items):
                    raise RuntimeError(f"Index {i} out of range", stmt.line, stmt.column)
                previous = lst.items[idx]
                lst.items[idx] = operand
                if not self._values_equal(previous, operand):
                    self.env.fire_var_watchers(stmt.target, lst, self)
                return operand
            if isinstance(operand, (DictionaryValue, EntityValue)):
                self.env.get_discourse().register_entity(operand, None if stmt.entity else stmt.target)
            if stmt.entity:
                entity = self._resolve_name(stmt.entity, stmt.line, stmt.column)
                previous = get_property(entity, stmt.target)
                if not set_property(entity, stmt.target, operand):
                    raise ProseTypeError(f'"{stmt.entity}" is not an entity', stmt.line, stmt.column)
                self.env.get_discourse().register_entity(entity)
                if not self._values_equal(previous, operand):
                    self.env.fire_watchers(stmt.entity, stmt.target, entity, operand, self)
            else:
                existing = self.env.lookup(stmt.target)
                if existing is None:
                    self.env.define(stmt.target, operand)
                else:
                    self.env.set(stmt.target, operand)
                if not self._values_equal(existing, operand):
                    self.env.fire_var_watchers(stmt.target, operand, self)
            return operand
        entity = None
        if stmt.entity:
            entity = self._resolve_name(stmt.entity, stmt.line, stmt.column)
            current_val = get_property(entity, stmt.target)
            if current_val is None:
                raise NameError(
                    f'Property "{stmt.target}" not found on {stmt.entity}', stmt.line, stmt.column
                )
        else:
            current_val = self.env.lookup(stmt.target)
            if current_val is None:
                raise NameError(f'"{stmt.target}" does not exist', stmt.line, stmt.column)
        current_num = self.to_number(current_val)
        operand_num = self.to_number(operand)
        new_num = current_num + operand_num if stmt.operation == "increase" else current_num - operand_num
        new_val = NumberValue(new_num)
        self.env.get_discourse().mention_scalar(new_val)
        if stmt.entity:
            set_property(entity, stmt.target, new_val)
            if current_num != new_num:
                self.env.fire_watchers(stmt.entity, stmt.target, entity, new_val, self)
        else:
            self.env.set(stmt.target, new_val)
            if current_num != new_num:
                self.env.fire_var_watchers(stmt.target, new_val, self)
        return new_val

    def _exec_try(self, stmt):
        thrown = None
        try:
            self._execute_block(stmt.try_block)
        except BaseException as exc:
            if isinstance(exc, (ReturnSignal, BreakSignal, ContinueSignal, GotoSignal)):
                thrown = exc
            else:
                if stmt.error_var:
                    msg = str(exc) if isinstance(exc, ProseError) else getattr(exc, "message", str(exc))
                    self.env.define(stmt.error_var, TextValue(msg))
                catch_env = self.env.push_scope()
                if stmt.error_var:
                    msg = str(exc) if isinstance(exc, ProseError) else getattr(exc, "message", str(exc))
                    catch_env.define(stmt.error_var, TextValue(msg))
                catch_interp = self._child(catch_env)
                catch_interp.output_buffer = self.output_buffer
                try:
                    catch_interp._execute_block(stmt.catch_block)
                except BaseException as ce:
                    thrown = ce
        if stmt.finally_block:
            try:
                self._execute_block(stmt.finally_block)
            except BaseException as fe:
                thrown = fe
        if thrown is not None:
            raise thrown

    # -- control flow -----------------------------------------------------------
    def _exec_if(self, stmt):
        if self.is_truthy(self.evaluate(stmt.condition)):
            self._execute_block(stmt.then_block)
            return NULL
        for elif_ in stmt.else_ifs:
            if self.is_truthy(self.evaluate(elif_["condition"])):
                self._execute_block(elif_["body"])
                return NULL
        if stmt.else_block:
            self._execute_block(stmt.else_block)
        return NULL

    def _exec_while(self, stmt):
        iterations = 0
        while self.is_truthy(self.evaluate(stmt.condition)):
            iterations += 1
            if iterations > 10000:
                raise RuntimeError("While loop exceeded maximum iterations", stmt.line, stmt.column)
            try:
                self._execute_block(stmt.body)
            except ContinueSignal:
                continue
            except BreakSignal:
                break
        return NULL

    def _exec_for_every(self, stmt):
        collection = self.env.lookup(stmt.collection_name)
        if not isinstance(collection, ListValue):
            raise ProseTypeError(f'"{stmt.collection_name}" is not a List', stmt.line, stmt.column)
        d = self.env.get_discourse()
        d.mention_collection(collection)
        for item in collection.items:
            self.env.define(stmt.iterator_var, item)
            self.env.define("each", item)
            d.loop_item = item
            d.it = item
            try:
                self._execute_block(stmt.body)
            except ContinueSignal:
                continue
            except BreakSignal:
                break
        d.loop_item = None
        return NULL

    def _exec_range_for(self, stmt):
        start = self.to_number(self.evaluate(stmt.from_expr))
        end = self.to_number(self.evaluate(stmt.to_expr))
        i = start
        while i <= end:
            self.env.define("each", NumberValue(i))
            try:
                self._execute_block(stmt.body)
            except ContinueSignal:
                i += 1
                continue
            except BreakSignal:
                break
            i += 1
        return NULL

    def _exec_whenever(self, stmt):
        def callback(_entity, _interp):
            if self.watcher_depth >= self.max_watcher_depth:
                return
            self.watcher_depth += 1
            try:
                watcher_env = self.env.push_scope()
                watcher_interp = self._child(watcher_env)
                watcher_interp._execute_block(stmt.body)
                for line in watcher_interp.output_buffer:
                    self._output(line)
            finally:
                self.watcher_depth -= 1

        self.env.root().add_watcher(ReactiveWatcher(stmt.entity_name, stmt.property_name, callback))
        return NULL

    def _exec_after(self, stmt):
        secs = self.to_number(self.evaluate(stmt.seconds_expr))
        if secs > 0:
            time.sleep(secs)
        self._execute_block(stmt.body)
        return NULL

    def _exec_every(self, stmt):
        secs = self.to_number(self.evaluate(stmt.seconds_expr))
        for _ in range(100):
            if secs > 0:
                time.sleep(secs)
            try:
                self._execute_block(stmt.body)
            except ContinueSignal:
                continue
            except BreakSignal:
                break
        return NULL

    # -- program / discourse operations ----------------------------------------
    def _exec_execute(self, stmt):
        from .lexer import Lexer
        from .parser import Parser

        var_value = self.env.lookup(stmt.var_name)
        if var_value is None:
            raise NameError(f'Variable "{stmt.var_name}" does not exist', stmt.line, stmt.column)
        code = self.stringify(var_value)
        tokens = Lexer(code, "<dynamic>").tokenize()
        program = Parser(tokens).parse()
        child_env = self.env.push_scope()
        child_interp = self._child(child_env)
        try:
            result = child_interp.interpret(program)
            if hasattr(result, "__await__"):
                raise RuntimeError("Async dynamic code is not supported")
        except ProseError as exc:
            raise RuntimeError(
                f"In dynamic code (from line {stmt.line}): line {exc.line}: {exc.message}",
                stmt.line, stmt.column,
            )
        except Exception as exc:
            raise RuntimeError(
                f"In dynamic code (from line {stmt.line}): {exc}", stmt.line, stmt.column
            )
        if result.output:
            self._output(result.output)
        return result.result

    def _exec_include(self, stmt):
        from .lexer import Lexer
        from .parser import Parser

        path_val = self.evaluate(stmt.path_expr)
        file_path = self._resolve_path(path_val)
        try:
            with open(file_path, "r", encoding="utf-8") as fh:
                source = fh.read()
            program = Parser(Lexer(source, file_path).tokenize()).parse()
            self._execute_block(program.statements)
        except Exception as exc:
            raise RuntimeError(f'Cannot include "{file_path}": {exc}', stmt.line, stmt.column)
        return NULL

    def _exec_alias(self, stmt):
        target = self.evaluate(stmt.target_expr)
        phrase = " ".join(stmt.alias_words)
        self.env.get_discourse().register_entity(target)
        self.env.get_discourse().alias(phrase, target)
        self.env.define(phrase, target)
        self.env.get_discourse().it = target
        return target

    def _exec_with(self, stmt):
        target = self.evaluate(stmt.target_expr)
        d = self.env.get_discourse()
        d.mention_path(self.stringify(target))
        d.it = target
        self._execute_block(stmt.body)
        return target

    # -- shell operations -------------------------------------------------------
    def _execute_shell_command(self, cmd_expr):
        cmd_value = self.evaluate(cmd_expr)
        return run_shell_command(self, self.stringify(cmd_value))

    def _exec_shell_stmt(self, stmt):
        result = self._execute_shell_command(stmt.command_expr)
        if result.code != 0:
            raise RuntimeError(shell_failure_message(result), stmt.line, stmt.column)
        if result.stdout:
            self._output(result.stdout.rstrip())
        if result.stderr:
            self._output(result.stderr.rstrip())
        return result

    def _exec_pipe_shell(self, stmt):
        cmd1 = self.stringify(self.evaluate(stmt.cmd1_expr))
        cmd2 = self.stringify(self.evaluate(stmt.cmd2_expr))
        result = run_shell_command(self, f"{cmd1} | {cmd2}")
        if result.code != 0:
            raise RuntimeError(shell_failure_message(result), stmt.line, stmt.column)
        if result.stdout:
            self._output(result.stdout.rstrip())
        if result.stderr:
            self._output(result.stderr.rstrip())
        return result

    # -- file operations --------------------------------------------------------
    def _exec_read_file(self, stmt):
        file_path = self._resolve_path(self.evaluate(stmt.path_expr))
        try:
            with open(file_path, "r", encoding="utf-8") as fh:
                content = fh.read()
            self.env.set(stmt.target_var, TextValue(content), True)
            self.env.get_discourse().mention_path(file_path)
            self.env.get_discourse().mention_scalar(self.env.lookup(stmt.target_var))
        except Exception as exc:
            raise RuntimeError(f'Cannot read file "{file_path}": {exc}', stmt.line, stmt.column)
        return NULL

    def _exec_write_file(self, stmt):
        content = self.stringify(self.evaluate(stmt.value_expr))
        file_path = self._resolve_path(self.evaluate(stmt.path_expr))
        try:
            with open(file_path, "w", encoding="utf-8") as fh:
                fh.write(content)
            self.env.get_discourse().mention_path(file_path)
        except Exception as exc:
            raise RuntimeError(f'Cannot write file "{file_path}": {exc}', stmt.line, stmt.column)
        return NULL

    def _exec_delete_file(self, stmt):
        file_path = self._resolve_path(self.evaluate(stmt.path_expr))
        self.env.get_discourse().mention_path(file_path)
        try:
            os.unlink(file_path)
        except Exception as exc:
            raise RuntimeError(f'Cannot delete "{file_path}": {exc}', stmt.line, stmt.column)
        return NULL

    def _exec_mkdir(self, stmt):
        file_path = self._resolve_path(self.evaluate(stmt.path_expr))
        try:
            os.makedirs(file_path, exist_ok=True)
            self.env.get_discourse().mention_path(file_path)
        except Exception as exc:
            raise RuntimeError(f'Cannot make directory "{file_path}": {exc}', stmt.line, stmt.column)
        return TextValue(file_path)

    def _exec_chdir(self, stmt):
        file_path = self.stringify(self.evaluate(stmt.path_expr))
        resolved = os.path.abspath(os.path.join(self.env.get_cwd(), file_path))
        try:
            if not os.path.isdir(resolved):
                raise Exception("not a directory")
            self.env.set_cwd(resolved)
            self.env.get_discourse().mention_path(resolved)
        except Exception as exc:
            raise RuntimeError(f'Cannot change directory to "{file_path}": {exc}', stmt.line, stmt.column)
        return TextValue(self.env.get_cwd())

    def _exec_copy_file(self, stmt):
        src = self._resolve_path(self.evaluate(stmt.from_expr))
        dst = self._resolve_path(self.evaluate(stmt.to_expr))
        try:
            shutil.copyfile(src, dst)
        except Exception as exc:
            raise RuntimeError(f'Cannot copy "{src}" to "{dst}": {exc}', stmt.line, stmt.column)
        return TextValue(dst)

    def _exec_rename_file(self, stmt):
        src = self._resolve_path(self.evaluate(stmt.from_expr))
        dst = self._resolve_path(self.evaluate(stmt.to_expr))
        try:
            os.rename(src, dst)
        except Exception as exc:
            raise RuntimeError(f'Cannot rename "{src}" to "{dst}": {exc}', stmt.line, stmt.column)
        return TextValue(dst)

    def _exec_touch_file(self, stmt):
        file_path = self._resolve_path(self.evaluate(stmt.path_expr))
        try:
            if os.path.exists(file_path):
                os.utime(file_path, None)
            else:
                open(file_path, "a", encoding="utf-8").close()
        except Exception as exc:
            raise RuntimeError(f'Cannot touch "{file_path}": {exc}', stmt.line, stmt.column)
        return TextValue(file_path)

    def _exec_append_file(self, stmt):
        content = self.stringify(self.evaluate(stmt.value_expr))
        file_path = self._resolve_path(self.evaluate(stmt.path_expr))
        try:
            with open(file_path, "a", encoding="utf-8") as fh:
                fh.write(content)
        except Exception as exc:
            raise RuntimeError(f'Cannot append to "{file_path}": {exc}', stmt.line, stmt.column)
        return NULL

    # ------------------------------------------------------------------
    # Verb calling and helpers
    # ------------------------------------------------------------------
    def _call_verb(self, verb_name, arg_exprs, line, column, implied=None):
        return call_verb(self, verb_name, arg_exprs, line, column, implied)

    def _call_verb_async(self, verb_name, arg_exprs, line, column, implied=None):
        from .async_evaluator import call_verb_async

        return call_verb_async(self, verb_name, arg_exprs, line, column, implied)

    def _start_verb_task(self, verb_name, definition, args, line, column):
        from .async_runtime import create_task
        from .async_evaluator import apply_verb_body_async

        async def run():
            return await apply_verb_body_async(self, verb_name, definition, args, line, column)

        return create_task(self, run, verb_name)

    def _start_worker_task(self, verb_name, definition, args, line, column):
        from .worker import start_worker_task

        return start_worker_task(self, verb_name, definition, args, line, column)

    def _emit_event(self, event_name, payload, line, column):
        from .async_runtime import assert_main_thread
        from .async_evaluator import emit_event_async

        assert_main_thread(self, "emit-event", line, column)
        return emit_event_async(self, event_name, payload, line, column)

    def _child(self, environment):
        return Interpreter(environment, {"debug": self.debug})

    def _mention_value(self, val):
        if not val:
            return
        if isinstance(val, (TaskValue, TimerValue, SubscriptionValue)):
            return
        d = self.env.get_discourse()
        d.mention_scalar(val)
        if isinstance(val, ListValue):
            d.mention_collection(val)
            for item in val.items:
                if isinstance(item, (DictionaryValue, EntityValue)):
                    d.register_entity(item)
        if isinstance(val, (DictionaryValue, EntityValue)):
            d.register_entity(val)

    def _resolve_name(self, name, line, column):
        if not name:
            raise NameError("Missing name", line, column)
        lower = name.lower()
        if lower in ANAPHOR_WORDS:
            return self.env.get_discourse().resolve_anaphor(lower, line, column, self.env.get_cwd())
        found = self.env.lookup(name)
        if found is not None:
            return found
        return self.env.get_discourse().resolve_phrase(str(name).split(), line, column)

    def _execute_block(self, statements):
        for stmt in statements:
            self.execute(stmt)

    def _register_labels(self):
        for i, stmt in enumerate(self.statements):
            if isinstance(stmt, AST.LabelStmt):
                self.label_map[stmt.name] = i

    def _tick(self, node):
        if not self.env.spend_step():
            raise RuntimeError(
                "Execution step limit exceeded", getattr(node, "line", 0), getattr(node, "column", 0)
            )

    def _trace(self, node):
        where = f"L{node.line}:{node.column}" if getattr(node, "line", 0) else "?"
        print(f"[debug] {where} {type(node).__name__}", file=os.sys.stderr)

    def stringify(self, val):
        if val is None:
            return "nothing"
        if isinstance(val, TextValue):
            return val.value
        if isinstance(val, NumberValue):
            return str(val)
        if isinstance(val, EntityValue):
            return val.name
        return str(val)

    def _values_equal(self, a, b):
        if a is b:
            return True
        if a is None or b is None:
            return False
        return self.stringify(a) == self.stringify(b)

    def _resolve_path(self, value):
        p = value if isinstance(value, str) else self.stringify(value)
        return p if os.path.isabs(p) else os.path.abspath(os.path.join(self.env.get_cwd(), p))

    def to_number(self, val):
        if isinstance(val, NumberValue):
            return val.value
        if isinstance(val, TextValue):
            try:
                return NumberValue(val.value).value
            except Exception:
                pass
        name = val.type_name() if hasattr(val, "type_name") else type(val).__name__
        raise RuntimeError(f"Cannot convert {name} to a Number")

    def is_truthy(self, val):
        if val is None:
            return False
        if isinstance(val, NumberValue):
            return val.value != 0
        if isinstance(val, TextValue):
            return len(val.value) > 0
        if isinstance(val, ListValue):
            return len(val.items) > 0
        return val.is_truthy()

    def _output(self, text):
        self.output_buffer.append(text)


def apply_binary_values(interp, op, left, right, line=0, column=0):
    if op == "followed_by":
        return TextValue(interp.stringify(left) + interp.stringify(right))
    if op in ("greater_than", "less_than", "greater_equal", "less_equal"):
        a = interp.to_number(left)
        b = interp.to_number(right)
        result = {
            "greater_than": a > b,
            "less_than": a < b,
            "greater_equal": a >= b,
            "less_equal": a <= b,
        }[op]
        return NumberValue(1 if result else 0)
    if op == "equal_to":
        return NumberValue(1 if interp.stringify(left) == interp.stringify(right) else 0)
    if op == "not_equal_to":
        return NumberValue(1 if interp.stringify(left) != interp.stringify(right) else 0)
    if op == "plus":
        if isinstance(left, NumberValue) and isinstance(right, NumberValue):
            return NumberValue(left.value + right.value)
        return TextValue(interp.stringify(left) + interp.stringify(right))
    if op == "modulo":
        return NumberValue(interp.to_number(left) % interp.to_number(right))
    if op == "minus":
        return NumberValue(interp.to_number(left) - interp.to_number(right))
    if op == "times":
        return NumberValue(interp.to_number(left) * interp.to_number(right))
    if op == "divided_by":
        den = interp.to_number(right)
        if den == 0:
            raise RuntimeError("Division by zero", line, column)
        return NumberValue(interp.to_number(left) / den)
    raise RuntimeError(f"Unknown binary operator: {op}", line, column)


def implied_value(interp):
    d = interp.env.get_discourse()
    if d.loop_item:
        return d.loop_item
    if d.last:
        return d.last
    if d.it:
        return d.it
    if d.those:
        return d.those
    return None


def should_map_over_list(definition, args):
    if not args or not isinstance(args[0], ListValue):
        return False
    if definition.native:
        return definition.maps_over_list is True
    slots = definition.slots if definition.slots else [{"role": None, "type": p} for p in definition.params]
    if not slots:
        return False
    return slots[0]["type"] not in ("list", "dictionary")


def match_type_strength(interp, arg, type_name):
    """Type-match strength for overload specificity."""
    if arg is None:
        return 0
    if type_name == "number":
        return 3 if isinstance(arg, NumberValue) else 0
    if type_name == "text":
        return 3 if isinstance(arg, TextValue) else 0
    if type_name == "list":
        return 3 if isinstance(arg, ListValue) else 0
    if type_name == "dictionary":
        return 3 if isinstance(arg, DictionaryValue) else 0
    if isinstance(arg, EntityValue) and arg.blueprint == type_name:
        return 3
    best = 0
    if isinstance(arg, DictionaryValue):
        ty = arg.get("type")
        if ty is not None and interp.stringify(ty) == type_name:
            best = max(best, 2)
    rec = interp.env.get_discourse().entity_for(arg)
    if rec:
        if type_name in rec["aliases"]:
            best = max(best, 2)
        for alias in rec["aliases"]:
            parts = re.split(r"\s+", alias)
            if parts and parts[-1] == type_name:
                best = max(best, 1)
    return best


def describe_arg_types(args):
    names = []
    for arg in args:
        if arg is not None and hasattr(arg, "type_name"):
            names.append(arg.type_name())
        else:
            names.append("nothing")
    return "(" + ", ".join(names) + ")"


def describe_verb_signature(definition):
    if isinstance(definition.slots, list):
        return "(" + ", ".join(slot["type"] for slot in definition.slots) + ")"
    if isinstance(definition.params, list):
        return "(" + ", ".join(str(param) for param in definition.params) + ")"
    return "(...)"


def no_overload_error(verb_name, definitions, args, line, column):
    expected = " or ".join(describe_verb_signature(definition) for definition in definitions)
    return ProseTypeError(
        f'Verb "{verb_name}" has no matching overload for {describe_arg_types(args)}; expected {expected}',
        line,
        column,
    )


def ambiguous_overload_error(verb_name, matches, args, line, column):
    options = " or ".join(describe_verb_signature(match["def"]) for match in matches)
    return ProseTypeError(
        f'Verb "{verb_name}" is ambiguous for {describe_arg_types(args)}; matches {options}',
        line,
        column,
    )


def match_overload_candidates(interp, definitions, args):
    matches = []
    for definition in definitions:
        if definition.native:
            matches.append({"def": definition, "strengths": [0 for _ in args]})
            continue
        if isinstance(definition.slots, list):
            slots = definition.slots
        else:
            slots = [{"role": None, "type": param} for param in definition.params]
        if len(slots) != len(args):
            continue
        strengths = []
        ok = True
        for slot, arg in zip(slots, args):
            strength = match_type_strength(interp, arg, slot["type"])
            if strength == 0:
                ok = False
                break
            strengths.append(strength)
        if ok:
            matches.append({"def": definition, "strengths": strengths})
    return matches


def pick_most_specific_overload(matches):
    for candidate in matches:
        dominates_all = True
        for other in matches:
            if other is candidate:
                continue
            strictly = False
            ok = True
            for cand_score, other_score in zip(candidate["strengths"], other["strengths"]):
                if cand_score < other_score:
                    ok = False
                    break
                if cand_score > other_score:
                    strictly = True
            if not ok or not strictly:
                dominates_all = False
                break
        if dominates_all:
            return candidate["def"]
    return None


def select_overload(interp, verb_name, definitions, args, line, column):
    """Select an overload for evaluated arguments; single defs pass through."""
    if len(definitions) == 1:
        return definitions[0]
    matches = match_overload_candidates(interp, definitions, args)
    if not matches:
        raise no_overload_error(verb_name, definitions, args, line, column)
    if len(matches) == 1:
        return matches[0]["def"]
    best = pick_most_specific_overload(matches)
    if best is not None:
        return best
    raise ambiguous_overload_error(verb_name, matches, args, line, column)


def try_select_overload(interp, verb_name, definitions, args, line, column):
    """Return a matching overload or None; ambiguity still raises."""
    if len(definitions) == 1:
        return definitions[0]
    matches = match_overload_candidates(interp, definitions, args)
    if not matches:
        return None
    if len(matches) == 1:
        return matches[0]["def"]
    best = pick_most_specific_overload(matches)
    if best is not None:
        return best
    raise ambiguous_overload_error(verb_name, matches, args, line, column)


def invoke_verb_defs(interp, verb_name, definitions, args, line, column):
    """Invoke an overload set with evaluated arguments, mapping lists as needed."""
    if len(definitions) == 1:
        return apply_verb(interp, verb_name, definitions[0], args, line, column)
    definition = try_select_overload(interp, verb_name, definitions, args, line, column)
    if definition is not None:
        return apply_verb(interp, verb_name, definition, args, line, column)
    if args and isinstance(args[0], ListValue):
        rest = args[1:]
        out = ListValue()
        for item in args[0].items:
            item_args = [item] + rest
            item_def = select_overload(interp, verb_name, definitions, item_args, line, column)
            out.push(apply_verb(interp, verb_name, item_def, item_args, line, column))
        finish_verb_result(interp, verb_name, out)
        return out
    raise no_overload_error(verb_name, definitions, args, line, column)


def invoke_verb(interp, verb_name, args, line, column):
    definitions = interp.env.lookup_verb_defs(verb_name)
    if not definitions:
        raise NameError(f'Verb "{verb_name}" is not defined', line, column)
    return invoke_verb_defs(interp, verb_name, definitions, args, line, column)


def invoke_function_value(interp, fn, args, line, column):
    if fn.defs and len(fn.defs) > 1:
        return invoke_verb_defs(interp, fn.name, fn.defs, args, line, column)
    if fn.def_ is not None:
        return apply_verb(interp, fn.name, fn.def_, args, line, column)
    definitions = interp.env.lookup_verb_defs(fn.name)
    if definitions:
        return invoke_verb_defs(interp, fn.name, definitions, args, line, column)
    raise NameError(f'Verb "{fn.name}" is not defined', line, column)


def call_verb(interp, verb_name, arg_exprs, line, column, implied=None):
    args = [interp.evaluate(e) for e in arg_exprs]
    if implied is not None:
        args = [implied] + args
    elif not args:
        last = implied_value(interp)
        if last:
            args = [last]
    return invoke_verb(interp, verb_name, args, line, column)


def apply_verb(interp, verb_name, definition, args, line, column):
    if not definition.native and definition.is_worker and hasattr(interp, "_start_worker_task"):
        return interp._start_worker_task(verb_name, definition, args, line, column)
    if not definition.native and definition.is_async and hasattr(interp, "_start_verb_task"):
        return interp._start_verb_task(verb_name, definition, args, line, column)
    if should_map_over_list(definition, args):
        rest = args[1:]
        out = ListValue()
        for item in args[0].items:
            out.push(apply_verb(interp, verb_name, definition, [item] + rest, line, column))
        finish_verb_result(interp, verb_name, out)
        return out
    if definition.native:
        try:
            result = _call_native(definition.execute, args, interp.env, interp)
        except ProseError:
            raise
        except Exception as exc:
            raise RuntimeError(str(exc), line, column)
        finish_verb_result(interp, verb_name, result)
        return result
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
        arg = args[i] if i < len(args) else None
        if arg is None or not arg_matches_type(interp, arg, slot["type"]):
            got = arg.type_name() if arg is not None else "nothing"
            raise ProseTypeError(f'Verb "{verb_name}" expected a {slot["type"]}, got {got}', line, column)
        if slot["type"] not in verb_env.variables:
            verb_env.define(slot["type"], arg)
        if slot["role"]:
            verb_env.define(slot["role"], arg)
            verb_env.define(f'{slot["role"]} {slot["type"]}', arg)
        interp.env.get_discourse().register_entity(arg, slot["type"])
    verb_interp = interp._child(verb_env)
    verb_interp.output_buffer = interp.output_buffer
    try:
        verb_interp._execute_block(definition.body)
    except ReturnSignal as sig:
        finish_verb_result(interp, verb_name, sig.value)
        return sig.value
    if not slots:
        last = implied_value(interp)
        if last:
            finish_verb_result(interp, verb_name, last)
            return last
    return NULL


_NATIVE_ARITY = {}


def _call_native(execute, args, env, interp):
    cache_key = id(execute)
    arity = _NATIVE_ARITY.get(cache_key)
    if arity is None:
        import inspect

        try:
            params = list(inspect.signature(execute).parameters.values())
            positional = [
                p for p in params
                if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD)
            ]
            arity = len(positional)
        except (TypeError, ValueError):
            arity = 3
        _NATIVE_ARITY[cache_key] = arity
    if arity <= 0:
        return execute()
    if arity == 1:
        return execute(args)
    return execute(args, env, interp)


def finish_verb_result(interp, verb_name, result):
    interp._mention_value(result)
    interp.env.get_discourse().remember_verb_result(verb_name, result)
    return result


def arg_matches_type(interp, arg, type_name):
    if arg is None:
        return False
    t = type_name
    if t == "number":
        return isinstance(arg, NumberValue)
    if t == "text":
        return isinstance(arg, TextValue)
    if t == "list":
        return isinstance(arg, ListValue)
    if t == "dictionary":
        return isinstance(arg, DictionaryValue)
    if isinstance(arg, EntityValue) and arg.blueprint == t:
        return True
    if isinstance(arg, DictionaryValue):
        ty = arg.get("type")
        if ty is not None and interp.stringify(ty) == t:
            return True
    rec = interp.env.get_discourse().entity_for(arg)
    if rec:
        if t in rec["aliases"]:
            return True
        for alias in rec["aliases"]:
            parts = re.split(r"\s+", alias)
            if parts and parts[-1] == t:
                return True
    return False


def run_keep(interp, source_expr, condition, line, column):
    source = interp.evaluate(source_expr)
    if not isinstance(source, ListValue):
        raise RuntimeError("keep requires a List", line, column)
    kept = ListValue()
    dropped = ListValue()
    d = interp.env.get_discourse()
    for item in source.items:
        interp.env.define("each", item)
        d.loop_item = item
        cond = interp.evaluate(condition)
        if interp.is_truthy(cond):
            kept.push(item)
        else:
            dropped.push(item)
    d.loop_item = None
    d.those = kept
    d.others = dropped
    d.mention_collection(kept)
    return kept


def shell_failure_message(result):
    detail = re.sub(r"\s+", " ", (result.stderr or result.stdout or "").strip())
    return detail or f"Shell command exited with code {result.code}"


def run_shell_command(interp, command):
    try:
        completed = subprocess.run(
            command,
            shell=True,
            capture_output=True,
            text=True,
            timeout=30,
            cwd=interp.env.get_cwd(),
        )
        return ShellResultValue(completed.stdout or "", completed.stderr or "", completed.returncode)
    except subprocess.TimeoutExpired as exc:
        return ShellResultValue(exc.stdout or "", exc.stderr or "Shell command timed out", 1)
    except Exception as exc:
        return ShellResultValue("", str(exc), 1)


def fetch_url(url, cwd=None):
    if not re.match(r"^https?://", url, re.I):
        raise Exception("the url must start with http:// or https://")
    try:
        with urllib.request.urlopen(url, timeout=15) as resp:
            return TextValue(resp.read().decode("utf-8"))
    except Exception as exc:
        raise Exception(str(exc))
