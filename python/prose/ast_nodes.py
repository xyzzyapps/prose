"""Abstract syntax tree nodes for Prose."""


class ASTNode:
    def __init__(self, line=0, column=0):
        self.line = line
        self.column = column


class Stmt(ASTNode):
    pass


class Expr(ASTNode):
    pass


class Program(ASTNode):
    def __init__(self, statements):
        super().__init__()
        self.statements = statements


class VariableDeclaration(Stmt):
    def __init__(self, type_name, var_name, line, column):
        super().__init__(line, column)
        self.type_name = type_name
        self.var_name = var_name
        self.heredoc_value = None


class PrintStmt(Stmt):
    def __init__(self, expression, line, column):
        super().__init__(line, column)
        self.expression = expression


class IfStmt(Stmt):
    def __init__(self, condition, then_block, else_block, else_ifs=None, line=0, column=0):
        super().__init__(line, column)
        self.condition = condition
        self.then_block = then_block
        self.else_block = else_block or []
        self.else_ifs = else_ifs or []


class WhileStmt(Stmt):
    def __init__(self, condition, body, line, column):
        super().__init__(line, column)
        self.condition = condition
        self.body = body


class ForEveryStmt(Stmt):
    def __init__(self, iterator_var, collection_name, body, line, column):
        super().__init__(line, column)
        self.iterator_var = iterator_var
        self.collection_name = collection_name
        self.body = body


class VerbDefinition(Stmt):
    def __init__(self, name, params, body, line, column, slots=None, is_worker=False):
        super().__init__(line, column)
        self.name = name
        self.params = params
        self.body = body
        self.slots = slots
        self.is_worker = is_worker


class VerbCall(Stmt):
    def __init__(self, verb_name, args, line, column):
        super().__init__(line, column)
        self.verb_name = verb_name
        self.args = args


class LabelStmt(Stmt):
    def __init__(self, name, line, column):
        super().__init__(line, column)
        self.name = name


class JumpStmt(Stmt):
    def __init__(self, label_name, line, column):
        super().__init__(line, column)
        self.label_name = label_name


class ExecuteStmt(Stmt):
    def __init__(self, var_name, line, column):
        super().__init__(line, column)
        self.var_name = var_name


class DictionarySetStmt(Stmt):
    def __init__(self, dict_name, key, value, line, column):
        super().__init__(line, column)
        self.dict_name = dict_name
        self.key = key
        self.value = value


class ListAddStmt(Stmt):
    def __init__(self, list_name, items, line, column):
        super().__init__(line, column)
        self.list_name = list_name
        self.items = items


class QueryStmt(Stmt):
    def __init__(self, type_name, collection, prop, value, line, column):
        super().__init__(line, column)
        self.type_name = type_name
        self.collection = collection
        self.property = prop
        self.value = value


class WheneverStmt(Stmt):
    def __init__(self, entity_name, property_name, body, line, column):
        super().__init__(line, column)
        self.entity_name = entity_name
        self.property_name = property_name
        self.body = body


class MutationStmt(Stmt):
    def __init__(self, operation, entity, target, value, line, column, index_expr=None):
        super().__init__(line, column)
        self.operation = operation
        self.entity = entity
        self.target = target
        self.value = value
        self.index_expr = index_expr


class ResultStmt(Stmt):
    def __init__(self, value, line, column):
        super().__init__(line, column)
        self.value = value


class ExpressionStmt(Stmt):
    def __init__(self, expression, line, column):
        super().__init__(line, column)
        self.expression = expression


class UsingStmt(Stmt):
    def __init__(self, verb_name, dsl_text, line, column):
        super().__init__(line, column)
        self.verb_name = verb_name
        self.dsl_text = dsl_text


class ShellStmt(Stmt):
    def __init__(self, command_expr, line, column):
        super().__init__(line, column)
        self.command_expr = command_expr


class ShellExpr(Expr):
    def __init__(self, command_expr, line, column):
        super().__init__(line, column)
        self.command_expr = command_expr


class LiteralExpr(Expr):
    def __init__(self, value_type, raw_value, line, column):
        super().__init__(line, column)
        self.value_type = value_type
        self.raw_value = raw_value


class VariableExpr(Expr):
    def __init__(self, name, line, column):
        super().__init__(line, column)
        self.name = name


class PropertyAccessExpr(Expr):
    def __init__(self, entity, prop, line, column):
        super().__init__(line, column)
        self.entity = entity
        self.property = prop


class BinaryOpExpr(Expr):
    def __init__(self, left, op, right, line, column):
        super().__init__(line, column)
        self.left = left
        self.op = op
        self.right = right


class CallExpr(Expr):
    def __init__(self, verb_name, args, line, column):
        super().__init__(line, column)
        self.verb_name = verb_name
        self.args = args


class TryStmt(Stmt):
    def __init__(self, try_block, catch_block, error_var=None, line=0, column=0, finally_block=None):
        super().__init__(line, column)
        self.try_block = try_block
        self.catch_block = catch_block
        self.error_var = error_var
        self.finally_block = finally_block or []


class ReadFileStmt(Stmt):
    def __init__(self, path_expr, target_var, line, column):
        super().__init__(line, column)
        self.path_expr = path_expr
        self.target_var = target_var


class WriteFileStmt(Stmt):
    def __init__(self, value_expr, path_expr, line, column):
        super().__init__(line, column)
        self.value_expr = value_expr
        self.path_expr = path_expr


class LogicalExpr(Expr):
    def __init__(self, left, op, right, line, column):
        super().__init__(line, column)
        self.left = left
        self.op = op
        self.right = right


class RangeForStmt(Stmt):
    def __init__(self, from_expr, to_expr, body, line, column):
        super().__init__(line, column)
        self.from_expr = from_expr
        self.to_expr = to_expr
        self.body = body


class PipeShellStmt(Stmt):
    def __init__(self, cmd1_expr, cmd2_expr, line, column):
        super().__init__(line, column)
        self.cmd1_expr = cmd1_expr
        self.cmd2_expr = cmd2_expr


class IncludeStmt(Stmt):
    def __init__(self, path_expr, line, column):
        super().__init__(line, column)
        self.path_expr = path_expr


class FilterExpr(Expr):
    def __init__(self, source_expr, condition, line, column):
        super().__init__(line, column)
        self.source_expr = source_expr
        self.condition = condition


class AfterStmt(Stmt):
    def __init__(self, seconds_expr, body, line, column):
        super().__init__(line, column)
        self.seconds_expr = seconds_expr
        self.body = body


class EveryStmt(Stmt):
    def __init__(self, seconds_expr, body, line, column):
        super().__init__(line, column)
        self.seconds_expr = seconds_expr
        self.body = body


class DeleteFileStmt(Stmt):
    def __init__(self, path_expr, line, column):
        super().__init__(line, column)
        self.path_expr = path_expr


class MkdirStmt(Stmt):
    def __init__(self, path_expr, line, column):
        super().__init__(line, column)
        self.path_expr = path_expr


class ChdirStmt(Stmt):
    def __init__(self, path_expr, line, column):
        super().__init__(line, column)
        self.path_expr = path_expr


class CopyFileStmt(Stmt):
    def __init__(self, from_expr, to_expr, line, column):
        super().__init__(line, column)
        self.from_expr = from_expr
        self.to_expr = to_expr


class RenameFileStmt(Stmt):
    def __init__(self, from_expr, to_expr, line, column):
        super().__init__(line, column)
        self.from_expr = from_expr
        self.to_expr = to_expr


class TouchFileStmt(Stmt):
    def __init__(self, path_expr, line, column):
        super().__init__(line, column)
        self.path_expr = path_expr


class AppendFileStmt(Stmt):
    def __init__(self, value_expr, path_expr, line, column):
        super().__init__(line, column)
        self.value_expr = value_expr
        self.path_expr = path_expr


class SequenceStmt(Stmt):
    def __init__(self, statements, line, column):
        super().__init__(line, column)
        self.statements = statements


class AliasStmt(Stmt):
    def __init__(self, target_expr, alias_words, line, column):
        super().__init__(line, column)
        self.target_expr = target_expr
        self.alias_words = alias_words


class KeepStmt(Stmt):
    def __init__(self, source_expr, condition, line, column):
        super().__init__(line, column)
        self.source_expr = source_expr
        self.condition = condition


class WithStmt(Stmt):
    def __init__(self, target_expr, body, line, column):
        super().__init__(line, column)
        self.target_expr = target_expr
        self.body = body


class UnaryExpr(Expr):
    def __init__(self, op, operand, line, column):
        super().__init__(line, column)
        self.op = op
        self.operand = operand


class IndexExpr(Expr):
    def __init__(self, object_expr, index_expr, line, column):
        super().__init__(line, column)
        self.object_expr = object_expr
        self.index_expr = index_expr


class FieldAccessExpr(Expr):
    def __init__(self, object_expr, field, line, column):
        super().__init__(line, column)
        self.object_expr = object_expr
        self.field = field


class BreakStmt(Stmt):
    pass


class ContinueStmt(Stmt):
    pass


class NopStmt(Stmt):
    pass


class CorefExpr(Expr):
    def __init__(self, kind, words, line, column):
        super().__init__(line, column)
        self.kind = kind
        self.words = words


class OfPropertyExpr(Expr):
    def __init__(self, prop, object_expr, line, column):
        super().__init__(line, column)
        self.property = prop
        self.object_expr = object_expr


class DictLiteralExpr(Expr):
    def __init__(self, pairs, line, column):
        super().__init__(line, column)
        self.pairs = pairs


class InfixVerbExpr(Expr):
    def __init__(self, left, verb_name, right, line, column):
        super().__init__(line, column)
        self.left = left
        self.verb_name = verb_name
        self.right = right


class ThenExpr(Expr):
    def __init__(self, left, verb_name, args, line, column):
        super().__init__(line, column)
        self.left = left
        self.verb_name = verb_name
        self.args = args


class ClosureExpr(Expr):
    def __init__(self, slots, body, line, column):
        super().__init__(line, column)
        self.slots = slots
        self.body = body


class AwaitExpr(Expr):
    def __init__(self, expression, line, column):
        super().__init__(line, column)
        self.expression = expression


class StartExpr(Expr):
    def __init__(self, expression, line, column):
        super().__init__(line, column)
        self.expression = expression


class ScheduleExpr(Expr):
    def __init__(self, seconds_expr, repeated, body, line, column):
        super().__init__(line, column)
        self.seconds_expr = seconds_expr
        self.repeated = repeated
        self.body = body


class ListenExpr(Expr):
    def __init__(self, event_name, slots, body, line, column):
        super().__init__(line, column)
        self.event_name = event_name
        self.slots = slots
        self.body = body


class OnMainThreadExpr(Expr):
    def __init__(self, body, line, column):
        super().__init__(line, column)
        self.body = body


class WaitStmt(Stmt):
    def __init__(self, seconds_expr, line, column):
        super().__init__(line, column)
        self.seconds_expr = seconds_expr


class TogetherStmt(Stmt):
    def __init__(self, body, line, column):
        super().__init__(line, column)
        self.body = body
