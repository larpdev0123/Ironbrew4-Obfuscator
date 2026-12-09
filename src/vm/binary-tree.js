function indent(code, spaces) {
  return code.split('\n').map((line) => line ? `${' '.repeat(spaces)}${line}` : line).join('\n');
}

export function createBinarySearchTree(virtuals, enumName, random, indentLevel = 0) {
  const nodes = [...virtuals].sort((a, b) => a.enum - b.enum);
  if (nodes.length === 0) return '';
  if (nodes.length === 1) return indent(nodes[0].code, indentLevel);

  if (nodes.length === 2) {
    const [first, second] = nodes;
    switch (random.int(4)) {
      case 0:
        return `if ${enumName} > ${first.enum} then\n${indent(second.code, indentLevel + 2)}\nelse\n${indent(first.code, indentLevel + 2)}\nend`;
      case 1:
        return `if ${enumName} == ${first.enum} then\n${indent(first.code, indentLevel + 2)}\nelse\n${indent(second.code, indentLevel + 2)}\nend`;
      case 2:
        return `if ${enumName} < ${second.enum} then\n${indent(first.code, indentLevel + 2)}\nelse\n${indent(second.code, indentLevel + 2)}\nend`;
      default:
        return `if ${enumName} ~= ${first.enum} then\n${indent(second.code, indentLevel + 2)}\nelse\n${indent(first.code, indentLevel + 2)}\nend`;
    }
  }

  const middle = Math.floor(nodes.length / 2);
  const left = nodes.slice(0, middle);
  const right = nodes.slice(middle);
  const leftCode = createBinarySearchTree(left, enumName, random, indentLevel + 2);
  const rightCode = createBinarySearchTree(right, enumName, random, indentLevel + 2);
  if (random.int(2) === 0) {
    return `if ${enumName} <= ${left.at(-1).enum} then\n${leftCode}\nelse\n${rightCode}\nend`;
  }
  return `if ${enumName} >= ${right[0].enum} then\n${rightCode}\nelse\n${leftCode}\nend`;
}
