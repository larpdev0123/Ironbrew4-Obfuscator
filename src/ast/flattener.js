import * as f from './factories.js';
import { createBinarySearchTree } from './control-flow.js';
import { collect } from './walk.js';

function delocalize(statement) {
  if (statement.type === 'LocalDecl') return f.assign(statement.names.map(f.identifier), statement.values.length ? statement.values : [f.nil()]);
  if (statement.type === 'LocalFunction') return f.assign([f.identifier(statement.name)], [f.functionExpression(statement.params, statement.body, statement.vararg)]);
  return statement;
}

export function controlFlowFlattener(ast, random) {
  const cffTableName = `cffTable_${random.range(0, 1000000000)}`;
  const runtimeTableNames = [];
  const usedNames = new Set();
  for (let i = 0, count = random.range(3, 7); i < count; i++) {
    let name;
    do { name = `runtimeTable_${random.range(0, 1000000000)}`; } while (usedNames.has(name));
    usedNames.add(name);
    runtimeTableNames.push(name);
  }
  const cffValues = Array.from({ length: random.range(12, 24) }, () => random.range(-500000, 500000));
  const usedRuntimeKeys = new Set();
  const uniqueKey = () => {
    let key;
    do { key = random.range(10000, 1000000000); } while (usedRuntimeKeys.has(key));
    usedRuntimeKeys.add(key);
    return key;
  };
  const pickTable = () => runtimeTableNames[random.range(0, runtimeTableNames.length)];
  const opaque = (target, pool) => {
    const count = random.range(2, 5);
    const terms = [];
    let offset = 0;
    for (let i = 0; i < count; i++) {
      const sign = random.range(0, 2) === 0 ? 1 : -1;
      const useRuntime = pool.length && random.range(0, 100) < 50;
      const entry = useRuntime ? pool[random.range(0, pool.length)] : null;
      const index = random.range(0, cffValues.length);
      const value = useRuntime ? entry.value : cffValues[index];
      offset += sign * value;
      terms.push({ sign, expression: useRuntime ? f.index(f.identifier(entry.table), f.number(entry.key)) : f.index(f.identifier(cffTableName), f.number(index + 1)) });
    }
    let result = f.number(target - offset);
    for (const term of terms) result = f.binary(term.sign === 1 ? '+' : '-', result, term.expression);
    return result;
  };
  const mutationsSafe = (body) => !collect(body, (node) => node.type === 'Call').length;
  function splitList(statements) {
    const groups = [];
    const maximum = random.range(2, 4);
    let size = maximum;
    let index = 0;
    let offset = false;
    while (index < statements.length) {
      const count = Math.min(size, statements.length - index);
      groups.push(statements.slice(index, index + count));
      index += size;
      if (offset) { size = maximum; offset = false; }
      if (random.range(0, 5) === 1) {
        size = random.range(0, 4) === 1 ? Math.max(1, size - 1) : 1;
        offset = true;
      }
    }
    return groups;
  }
  function flatten(statements, isTopLevel = false) {
    if (statements.length < 8) return statements;
    const groups = splitList(statements);
    const main = `cffMain_${random.range(0, 1000000000)}`;
    random.range(groups.length + 20, groups.length + 40);
    const locals = statements.flatMap((statement) => statement.type === 'LocalDecl' ? statement.names : statement.type === 'LocalFunction' ? [statement.name] : []);
    const keys = [];
    let key = random.range(10, groups.length + 20);
    while (keys.length < groups.length + 5) {
      key += random.range(15, 50);
      if (!keys.includes(key)) keys.push(key);
    }
    const safe = mutationsSafe(f.block(statements)) || isTopLevel;
    const pool = [];
    const nodes = [];
    let cacheGroup = -1;
    let cacheKey;
    let cacheTable;
    if (random.range(0, 2) === 0 || groups.length === 1) {
      cacheGroup = groups.length >= 2 ? random.range(1, groups.length) : 0;
      cacheKey = uniqueKey();
      cacheTable = pickTable();
    }
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i].map(delocalize);
      const injected = [];
      if (random.range(0, 100) < 60) {
        const mutate = safe && pool.length && random.range(0, 100) < 60;
        if (mutate) {
          const [existing] = pool.splice(random.range(0, pool.length), 1);
          injected.push(f.assign([f.index(f.identifier(existing.table), f.number(existing.key))], [opaque(existing.value, pool)]));
          pool.push(existing);
        } else {
          const entry = { table: pickTable(), key: uniqueKey(), value: random.range(-500000, 500000) };
          injected.push(safe
            ? f.assign([f.index(f.identifier(entry.table), f.number(entry.key))], [opaque(entry.value, pool)])
            : f.ifStatement(f.unary('not', f.index(f.identifier(entry.table), f.number(entry.key))), f.block([
                f.assign([f.index(f.identifier(entry.table), f.number(entry.key))], [opaque(entry.value, pool)]),
              ])));
          pool.push(entry);
        }
      }
      const replacement = f.assign([f.identifier(main)], [opaque(keys[i + 1], pool)]);
      if (i === cacheGroup) {
        const cached = f.index(f.identifier(cacheTable), f.number(cacheKey));
        const init = f.block([replacement, f.assign([cached], [f.identifier(main)])]);
        injected.push(f.ifStatement(f.unary('not', cached), init, f.block([f.assign([f.identifier(main)], [cached])])));
      } else {
        injected.push(replacement);
      }
      for (let j = injected.length - 1; j > 0; j--) {
        const k = random.range(0, j + 1);
        [injected[j], injected[k]] = [injected[k], injected[j]];
      }
      let max = group.findIndex((statement) => ['Return', 'Break'].includes(statement.type));
      if (max < 0) max = group.length;
      for (const statement of injected) {
        group.splice(random.range(0, max + 1), 0, statement);
        max++;
      }
      nodes.push({ key: keys[i], body: group });
    }
    nodes.push({ key: keys.at(-1), body: [random.range(0, 3) === 0 ? f.breakStatement() : f.assign([f.identifier(main)], [f.number(keys.at(-1))])] });
    const tree = createBinarySearchTree(nodes, main, random);
    return [f.localDecl([main, ...new Set(locals)], [f.number(keys[0])]), f.whileStatement(f.binary('~=', f.identifier(main), f.number(keys.at(-1))), f.block(tree.statements))];
  }
  function visit(node) {
    if (node.type === 'LocalFunction' && ['iterator', 'dispatch', 'wrapped'].includes(node.name) || node.type === 'LocalFunction' && node.name.includes('read')) return;
    if (node.type === 'Call' && node.callee.type === 'Identifier' && node.callee.name === 'string_gsub') return;
    if (node.type === 'Function') {
      for (const statement of node.body.statements) visit(statement);
      node.body.statements = flatten(node.body.statements);
      return;
    }
    if (node.type === 'Block') { for (const statement of node.statements) visit(statement); return; }
    if (node.type === 'Do') { for (const statement of node.body.statements) visit(statement); return; }
    for (const [key, value] of Object.entries(node)) {
      if (value?.type === 'Block') for (const statement of value.statements) visit(statement);
      else if (key === 'clauses') for (const clause of value) for (const statement of clause.body.statements) visit(statement);
      else if (key === 'elseBody' && value) for (const statement of value.statements) visit(statement);
    }
  }
  for (const statement of ast.statements) visit(statement);
  ast.statements = flatten(ast.statements, true);
  ast.statements.unshift(f.localDecl([cffTableName], [f.table(cffValues.map((value) => ({ value: f.number(value) })))]), ...runtimeTableNames.map((name) => f.localDecl([name], [f.table()])));
  return ast;
}
