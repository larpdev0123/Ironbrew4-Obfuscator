import * as f from './factories.js';

export function createBinarySearchTree(nodes, name, random) {
  switch (nodes.length) {
    case 0: return f.block();
    case 1: return nodes[0].body;
    case 2: {
      if (random.range(0, 2) === 0) {
        return f.block([f.ifStatement(f.binary('>', f.identifier(name), f.number(nodes[0].key + random.range(2, 10))), nodes[1].body, nodes[0].body)]);
      }
      return f.block([f.ifStatement(f.binary('<', f.identifier(name), f.number(nodes[1].key - random.range(2, 10))), nodes[0].body, nodes[1].body)]);
    }
    default: {
      const ordered = [...nodes].sort((a, b) => a.key - b.key);
      const middle = Math.floor(ordered.length / 2);
      const split1 = ordered.slice(0, middle);
      const split2 = ordered.slice(middle);
      const [left, right] = random.range(0, 2) === 0 ? [split1, split2] : [split2, split1];
      const condition = left === split1
        ? f.binary('<=', f.identifier(name), f.number(split1.at(-1).key))
        : f.binary('>=', f.identifier(name), f.number(split2[0].key));
      return f.block([f.ifStatement(condition, createBinarySearchTree(left, name, random), createBinarySearchTree(right, name, random))]);
    }
  }
}

function transformable(condition) {
  if (condition.type !== 'Binary') return false;
  if (condition.operator === '~=') return false;
  if (condition.right.type === 'Identifier') return false;
  if (condition.left.type === 'Identifier' && condition.left.name === '_IB_CONDITION_RESULT_') return false;
  if (condition.right.type === 'Literal' && ['nil', 'false'].includes(condition.right.text)) return false;
  return true;
}

export function controlFlowRewriter(ast, random, writeAsAssignment = false) {
  function visitBlock(block) {
    const output = [];
    for (const statement of block.statements) {
      visit(statement);
      if (statement.type === 'If' && statement.elseBody && statement.clauses.length === 1 && random.range(1, 11) > 5) {
        output.push(...statement.output);
      } else {
        output.push(statement);
      }
    }
    block.statements = output;
  }
  function visit(node) {
    if (node.type === 'Block') visitBlock(node);
    else {
      for (const [key, value] of Object.entries(node)) {
        if (key === 'body') visit(value);
        else if (value?.type === 'Block') visit(value);
        else if (key === 'clauses') for (const clause of value) visit(clause.body);
        else if (key === 'elseBody' && value) visit(value);
      }
    }
    if (node.type !== 'If') return;
    const condition = node.clauses[0].condition;
    if (condition.type !== 'Binary') return;
    const branches = [...node.clauses];
    if (node.elseBody) branches.push({ condition: null, body: node.elseBody });
    if (branches.length < 2 || !transformable(condition)) return;
    if (branches.some((branch) => branch.condition && !transformable(branch.condition))) return;
    const keys = [];
    const used = new Set();
    for (let i = 0; i < branches.length; i++) {
      let key;
      do { key = random.range(5, 10000000); } while (used.has(key));
      used.add(key);
      keys.push(key);
    }
    let value = f.number(keys[0]);
    for (let i = 1; i < branches.length - 1; i++) {
      value = f.binary('or', value, f.binary('and', branches[i].condition, f.number(keys[i])));
    }
    value = f.binary('or', f.binary('and', condition, value), f.number(keys.at(-1)));
    const assignment = writeAsAssignment
      ? f.assign([f.identifier('_IB_CONDITION_RESULT_')], [value])
      : f.localDecl(['_IB_CONDITION_RESULT_'], [value]);
    const nodes = branches.map((branch, i) => ({ key: keys[i], body: branch.body })).sort((a, b) => a.key - b.key);
    node.output = [assignment, ...createBinarySearchTree(nodes, '_IB_CONDITION_RESULT_', random).statements];
  }
  visit(ast);
  return ast;
}
