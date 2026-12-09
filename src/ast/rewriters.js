import * as factories from './factories.js';

function rewriteChildren(node, visit) {
  const next = { ...node };
  if (node.type === 'Block') next.statements = node.statements.flatMap((statement) => visit(statement));
  if (node.type === 'LocalDecl') next.values = node.values.map((value) => visit(value));
  if (node.type === 'LocalFunction') next.body = visit(node.body);
  if (node.type === 'FunctionDeclaration') {
    next.target = visit(node.target);
    next.body = visit(node.body);
  }
  if (node.type === 'Assign') {
    next.targets = node.targets.map((target) => visit(target));
    next.values = node.values.map((value) => visit(value));
  }
  if (node.type === 'CallStatement') next.expression = visit(node.expression);
  if (node.type === 'Return') next.values = node.values.map((value) => visit(value));
  if (node.type === 'Do') next.body = visit(node.body);
  if (node.type === 'While') {
    next.condition = visit(node.condition);
    next.body = visit(node.body);
  }
  if (node.type === 'Repeat') {
    next.body = visit(node.body);
    next.condition = visit(node.condition);
  }
  if (node.type === 'NumericFor') {
    next.start = visit(node.start);
    next.limit = visit(node.limit);
    if (next.step) next.step = visit(next.step);
    next.body = visit(node.body);
  }
  if (node.type === 'GenericFor') {
    next.values = node.values.map((value) => visit(value));
    next.body = visit(node.body);
  }
  if (node.type === 'If') {
    next.clauses = node.clauses.map((clause) => ({ condition: visit(clause.condition), body: visit(clause.body) }));
    if (next.elseBody) next.elseBody = visit(next.elseBody);
  }
  if (node.type === 'Unary') next.argument = visit(node.argument);
  if (node.type === 'Binary') {
    next.left = visit(node.left);
    next.right = visit(node.right);
  }
  if (node.type === 'Parenthesized') next.expression = visit(node.expression);
  if (node.type === 'Member') next.object = visit(node.object);
  if (node.type === 'Index') {
    next.object = visit(node.object);
    next.key = visit(node.key);
  }
  if (node.type === 'Call') {
    next.callee = visit(node.callee);
    next.args = node.args.map((arg) => visit(arg));
  }
  if (node.type === 'Table') next.fields = node.fields.map((field) => ({ ...field, key: field.key ? visit(field.key) : null, value: visit(field.value) }));
  if (node.type === 'Function') next.body = visit(node.body);
  return next;
}

/** Generic top-down AST visitor; false skips children and a replacement skips the original subtree. */
export function rewrite(node, visitor) {
  const visited = visitor(node);
  if (visited === false) return node;
  if (visited !== undefined) return visited;
  return rewriteChildren(node, (child) => rewrite(child, visitor));
}

function visitBlockStatements(block, visitor) {
  const statements = [];
  for (const statement of block.statements) {
    const result = visitor(statement);
    if (Array.isArray(result)) statements.push(...result);
    else statements.push(result);
  }
  block.statements = statements;
}

export function doStatementRewriter(ast, random) {
  function doIfy(statement) {
    if (['LocalDecl', 'LocalFunction'].includes(statement.type) || random.range(0, 12) !== 0) return statement;
    return factories.doStatement(factories.block([statement]));
  }
  function visit(node) {
    if (node.type !== 'Block') return node;
    for (const statement of node.statements) visit(statement);
    visitBlockStatements(node, doIfy);
    return node;
  }
  return visit(ast);
}

const REPLACE_NAMES = new Set([
  'STRLIST_INDEX', 'PROTOLIST_INDEX', 'PARAMETERCOUNT_INDEX',
  'UPVALUECOUNT_INDEX', 'INSTRUCTIONSCOUNT_INDEX', 'INSTRUCTIONS_INDEX',
  'CONSTANTSCOUNT_INDEX', 'CONSTANTS_INDEX', 'PROTOTYPESCOUNT_INDEX', 'PROTOTYPES_INDEX', 'MAINPROTO_INDEX',
  'VARARGLEN_INDEX', 'VARARGLIST_INDEX', 'UPVALUESTORE_INDEX', 'UPVALUEINDEX_INDEX',
  'UPVALUEVALUE_INDEX', 'INSTRUTIONENUM_INDEX', 'A_REGISTER', 'B_REGISTER', 'C_REGISTER', 'D_REGISTER', 'AUX_INDEX',
]);

export function identifierRewriter(ast, random, bytecode, entryPoint, stringIndices = false) {
  const randomNumbers = new Map();
  const used = new Set();
  function replacement(name) {
    if (randomNumbers.has(name)) return randomNumbers.get(name);
    let number;
    do { number = random.range(1, REPLACE_NAMES.size * 2); } while (used.has(number));
    used.add(number);
    randomNumbers.set(name, number);
    return number;
  }
  return rewrite(ast, (node) => {
    if (node.type !== 'Identifier') return undefined;
    if (node.name === 'BYTECODE_STRING') return factories.string(bytecode);
    if (node.name === 'MAINPROTO_INDEX') return factories.number(entryPoint + 1);
    if (REPLACE_NAMES.has(node.name)) {
      return stringIndices ? factories.string(node.name) : factories.number(replacement(node.name));
    }
    return undefined;
  });
}
