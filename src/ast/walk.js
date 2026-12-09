export function childNodes(node) {
  if (!node || typeof node !== 'object') return [];
  const children = [];
  switch (node.type) {
    case 'Block':
      children.push(...node.statements);
      break;
    case 'LocalDecl': children.push(...node.values); break;
    case 'LocalFunction': children.push(node.body); break;
    case 'FunctionDeclaration': children.push(node.target, node.body); break;
    case 'Assign': children.push(...node.targets, ...node.values); break;
    case 'CallStatement': children.push(node.expression); break;
    case 'Return': children.push(...node.values); break;
    case 'Do': children.push(node.body); break;
    case 'While': children.push(node.condition, node.body); break;
    case 'Repeat': children.push(node.body, node.condition); break;
    case 'NumericFor': children.push(node.start, node.limit, node.step, node.body); break;
    case 'GenericFor': children.push(...node.values, node.body); break;
    case 'If':
      for (const clause of node.clauses) children.push(clause.condition, clause.body);
      if (node.elseBody) children.push(node.elseBody);
      break;
    case 'Unary': children.push(node.argument); break;
    case 'Binary': children.push(node.left, node.right); break;
    case 'Parenthesized': children.push(node.expression); break;
    case 'Member': children.push(node.object); break;
    case 'Index': children.push(node.object, node.key); break;
    case 'Call': children.push(node.callee, ...node.args); break;
    case 'Table':
      for (const field of node.fields) {
        if (field.key) children.push(field.key);
        children.push(field.value);
      }
      break;
    case 'Function': children.push(node.body); break;
    default: break;
  }
  return children.filter(Boolean);
}

/** Pre-order AST walk. Return false from visitor to skip a node's children. */
export function walk(node, visitor) {
  if (!node || typeof node !== 'object') return;
  if (visitor(node) === false) return;
  for (const child of childNodes(node)) walk(child, visitor);
}

export function collect(node, predicate) {
  const result = [];
  walk(node, (child) => {
    if (predicate(child)) result.push(child);
  });
  return result;
}

export function cloneAst(node) {
  return structuredClone(node);
}
