function expressionList(expressions, indent) {
  return expressions.map((expression) => printExpression(expression, indent)).join(', ');
}

function parameters(params, vararg) {
  return [...params, ...(vararg ? ['...'] : [])].join(', ');
}

function needsExpressionParentheses(expression) {
  return !['Identifier', 'Member', 'Index', 'Call', 'Parenthesized'].includes(expression.type);
}

export function printExpression(expression, indent = 0) {
  switch (expression.type) {
    case 'Identifier': return expression.name;
    case 'Literal': return expression.text;
    case 'Vararg': return '...';
    case 'Parenthesized': return `(${printExpression(expression.expression, indent)})`;
    case 'Unary': return `(${expression.operator} ${printExpression(expression.argument, indent)})`;
    case 'Binary': return `(${printExpression(expression.left, indent)} ${expression.operator} ${printExpression(expression.right, indent)})`;
    case 'MethodDefinition': return `${printExpression(expression.object, indent)}:${expression.method}`;
    case 'Member': {
      const object = needsExpressionParentheses(expression.object) ? `(${printExpression(expression.object, indent)})` : printExpression(expression.object, indent);
      return `${object}.${expression.name}`;
    }
    case 'Index': {
      const object = needsExpressionParentheses(expression.object) ? `(${printExpression(expression.object, indent)})` : printExpression(expression.object, indent);
      return `${object}[${printExpression(expression.key, indent)}]`;
    }
    case 'Call': {
      const callee = printExpression(expression.callee, indent);
      const args = expressionList(expression.args, indent);
      return expression.method ? `${callee}:${expression.method}(${args})` : `${callee}(${args})`;
    }
    case 'Table': {
      const fields = expression.fields.map((field) => {
        if (!field.key) return printExpression(field.value, indent);
        const key = field.named ? field.key.text.slice(1, -1) : `[${printExpression(field.key, indent)}]`;
        return `${key} = ${printExpression(field.value, indent)}`;
      });
      return `{${fields.join(', ')}}`;
    }
    case 'Function': {
      const body = printBlock(expression.body, indent + 2).trimEnd();
      return `(function(${parameters(expression.params, expression.vararg)})\n${body}\n${' '.repeat(indent)}end)`;
    }
    default:
      throw new Error(`Unsupported expression node: ${expression.type}`);
  }
}

export function printStatement(statement, indent = 0) {
  const pad = ' '.repeat(indent);
  switch (statement.type) {
    case 'LocalDecl':
      return `${pad}local ${statement.names.join(', ')}${statement.values.length ? ` = ${expressionList(statement.values, indent)}` : ''}`;
    case 'LocalFunction':
      return `${pad}local function ${statement.name}(${parameters(statement.params, statement.vararg)})\n${printBlock(statement.body, indent + 2)}\n${pad}end`;
    case 'FunctionDeclaration':
      return `${pad}function ${printExpression(statement.target, indent)}(${parameters(statement.params, statement.vararg)})\n${printBlock(statement.body, indent + 2)}\n${pad}end`;
    case 'Assign':
      return `${pad}${statement.targets.map((target) => printExpression(target, indent)).join(', ')} = ${expressionList(statement.values, indent)}`;
    case 'CallStatement':
      return `${pad}${printExpression(statement.expression, indent)}`;
    case 'Return':
      return `${pad}return${statement.values.length ? ` ${expressionList(statement.values, indent)}` : ''}`;
    case 'Break': return `${pad}break`;
    case 'Continue': return `${pad}continue`;
    case 'Do':
      return `${pad}do\n${printBlock(statement.body, indent + 2)}\n${pad}end`;
    case 'While':
      return `${pad}while (${printExpression(statement.condition, indent)}) do\n${printBlock(statement.body, indent + 2)}\n${pad}end`;
    case 'Repeat':
      return `${pad}repeat\n${printBlock(statement.body, indent + 2)}\n${pad}until (${printExpression(statement.condition, indent)})`;
    case 'NumericFor':
      return `${pad}for ${statement.name} = ${printExpression(statement.start, indent)}, ${printExpression(statement.limit, indent)}${statement.step ? `, ${printExpression(statement.step, indent)}` : ''} do\n${printBlock(statement.body, indent + 2)}\n${pad}end`;
    case 'GenericFor':
      return `${pad}for ${statement.names.join(', ')} in ${expressionList(statement.values, indent)} do\n${printBlock(statement.body, indent + 2)}\n${pad}end`;
    case 'If': {
      const lines = [];
      for (let i = 0; i < statement.clauses.length; i++) {
        const clause = statement.clauses[i];
        lines.push(`${pad}${i === 0 ? 'if' : 'elseif'} (${printExpression(clause.condition, indent)}) then`);
        lines.push(printBlock(clause.body, indent + 2));
      }
      if (statement.elseBody) {
        lines.push(`${pad}else`);
        lines.push(printBlock(statement.elseBody, indent + 2));
      }
      lines.push(`${pad}end`);
      return lines.join('\n');
    }
    default:
      throw new Error(`Unsupported statement node: ${statement.type}`);
  }
}

export function printBlock(block, indent = 0) {
  return block.statements.map((statement) => printStatement(statement, indent)).join('\n');
}

export function printAst(ast) {
  return printBlock(ast);
}
