import * as f from './factories.js';
import { printAst, printStatement } from './printer.js';
import { parseLua } from './parser.js';

const SKIP = new Set(['dispatch', 'wrapClosure']);
const IDENT_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PARAMS = ['a', 'b', 'c', 'd', 'e', 'x', 'y', 'z', 'n', 'i', 'k', 'v', 't', 'cnt', 'idx', 'val', 'tmp', 'res', 'len', 'pos', 'off', 'buf', 'node', 'data'];
const KEYWORDS = new Set(['and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'goto', 'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while']);

function freeNames(root, enclosing = new Set()) {
  const reads = new Set();
  const writes = new Set();
  let unsafe = false;
  function visit(node, scope) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'Return' || node.type === 'Break') unsafe = true;
    if (node.type === 'Vararg') unsafe = true;
    if (node.type === 'LocalDecl') {
      for (const value of node.values) visit(value, scope);
      for (const name of node.names) scope.add(name);
      return;
    }
    if (node.type === 'LocalFunction') {
      scope.add(node.name);
      visit(node.body, new Set(scope));
      return;
    }
    if (node.type === 'Function') { visit(node.body, new Set([...scope, ...node.params])); return; }

    if (node.type === 'Assign') {
      for (const target of node.targets) {
        visit(target, scope);
        if (target.type === 'Identifier' && !scope.has(target.name) && enclosing.has(target.name)) writes.add(target.name);
      }
      for (const value of node.values) visit(value, scope);
      return;
    }
    if (node.type === 'Identifier' && !scope.has(node.name) && enclosing.has(node.name)) reads.add(node.name);
    for (const [key, value] of Object.entries(node)) {
      if (key === 'names' || key === 'params') continue;
      if (Array.isArray(value)) for (const child of value) visit(child, scope);
      else if (value && typeof value === 'object') visit(value, scope);
    }
  }
  visit(root, new Set());
  return { reads, writes, unsafe };
}

export function modulizer(ast, random) {
  const usedNames = new Set();
  const numName = () => {
    let value;
    do { value = random.range(-10000, 10000); } while (usedNames.has(String(value)));
    usedNames.add(String(value));
    return value;
  };
  const moduleName = (() => {
    let name;
    do {
      let suffix = '';
      for (let i = 0, n = random.range(1, 3); i < n; i++) suffix += IDENT_CHARS[random.range(0, IDENT_CHARS.length)];
      name = `_IB_MODULIZER_${suffix}`;
    } while (KEYWORDS.has(name) || usedNames.has(name));
    usedNames.add(name);
    return name;
  })();
  const entryName = numName();
  const methods = [];
  const realMethods = [];
  const fakeMethods = [];

  const scopes = [new Set()];
  function flatLocals() {
    return new Set(scopes.flatMap((scope) => [...scope]));
  }
  // Declarations are registered as lists are visited, mirroring the C# scope stack.
  function extractWithScope(block, outer = flatLocals()) {
    const output = [];
    const enclosing = new Set(outer);
    const seen = new Set();
    for (let i = 0; i < block.statements.length; i++) {
      const statement = block.statements[i];
      const remaining = block.statements.length - i;
      if (remaining >= 2 && random.range(0, 100) < 75) {
        const length = random.range(2, Math.min(80, remaining) + 1);
        const chunk = block.statements.slice(i, i + length);
        const analysis = freeNames(f.block(chunk), enclosing);
        if (!analysis.unsafe) {
          const captures = [...new Set([...analysis.reads, ...analysis.writes])].sort();
          const writes = [...analysis.writes].sort();
          const method = numName();
          const definition = `[${method}] = function(${captures.join(', ')})\n${chunk.map((item) => printStatement(item)).join('\n')}\n${writes.length ? `return ${writes.join(', ')}` : ''}end`;
          realMethods.push(method);
          methods.push([definition]);
          output.push(writes.length ? f.assign(writes.map(f.identifier), [f.call(f.index(f.identifier(moduleName), f.number(method)), captures.map(f.identifier))]) : f.callStatement(f.call(f.index(f.identifier(moduleName), f.number(method)), captures.map(f.identifier))));
          i += length - 1;
          continue;
        }
      }
      if (statement.type === 'LocalDecl' && statement.values.length && random.range(0, 100) < 40) {
        const analysis = freeNames(f.block(statement.values), enclosing);
        if (!analysis.unsafe) {
          const captures = [...analysis.reads].sort();
          const seen = new Set();
          let unsafeExpression = false;
          for (const value of statement.values) {
            const names = [];
            const scan = (node) => {
              if (node.type === 'Identifier') names.push(node.name);
              for (const child of Object.values(node)) {
                if (Array.isArray(child)) child.forEach((item) => item?.type && scan(item));
                else if (child?.type) scan(child);
              }
            };
            scan(value);
            if (names.some((name) => statement.names.includes(name)) || names.some((name) => seen.has(name))) unsafeExpression = true;
          }
          if (unsafeExpression) continue;
          const method = numName();
          realMethods.push(method);
          methods.push([`[${method}] = function(${captures.join(', ')})\nreturn ${statement.values.map((value) => printStatement(f.returnStatement([value])).trim().slice(7)).join(', ')}\nend`]);
          output.push(f.localDecl(statement.names, [f.call(f.index(f.identifier(moduleName), f.number(method)), captures.map(f.identifier))]));
          for (const name of statement.names) { enclosing.add(name); seen.add(name); }
          continue;
        }
      }
      visitStatement(statement);
      output.push(statement);
      if (statement.type === 'LocalDecl') for (const name of statement.names) { enclosing.add(name); seen.add(name); }
      if (statement.type === 'LocalFunction') enclosing.add(statement.name);
    }
    block.statements = output;
  }
  function visitStatement(node) {
    if (node.type === 'Block') return extractWithScope(node);
    if (node.type === 'LocalFunction' && SKIP.has(node.name) || node.type === 'FunctionDeclaration' && SKIP.has(node.name)) return;
    if (node.type === 'LocalFunction' || node.type === 'FunctionDeclaration') {
      if (node.type === 'LocalFunction') enclosing.add(node.name);
      scopes.push(new Set(node.params));
      extractWithScope(node.body);
      scopes.pop();
      return;
    }
    for (const [key, value] of Object.entries(node)) {
      if (value?.type === 'Block') {
        scopes.push(new Set());
        if (node.type === 'NumericFor') scopes.at(-1).add(node.name);
        if (node.type === 'GenericFor') for (const name of node.names) scopes.at(-1).add(name);
        extractWithScope(value);
        scopes.pop();
      } else if (key === 'clauses') for (const clause of value) {
        scopes.push(new Set());
        extractWithScope(clause.body);
        scopes.pop();
      } else if (key === 'elseBody' && value) {
        scopes.push(new Set());
        extractWithScope(value);
        scopes.pop();
      }
    }
  }
  extractWithScope(ast);
  const topLevel = printAst(ast);
  const allMethods = [...realMethods, ...fakeMethods];
  for (let i = 0, count = random.range(4, 11); i < count; i++) fakeMethods.push(numName());
  allMethods.push(...fakeMethods);
  function fakeBody(name) {
    const params = [];
    const paramCount = random.range(1, 7);
    while (params.length < paramCount) {
      const param = PARAMS[random.range(0, PARAMS.length)];
      if (!params.includes(param)) params.push(param);
    }
    const locals = [...params];
    const lines = [];
    for (let i = 0, count = random.range(3, 10); i < count; i++) {
      const kind = random.range(0, 7);
      if (kind === 0 && locals.length) {
        const target = locals[random.range(0, locals.length)];
        const op = ['+', '-', '*'][random.range(0, 3)];
        const rhs = locals.length > 1 && random.range(0, 100) < 50 ? locals[random.range(0, locals.length)] : String(random.range(1, 64));
        lines.push(`${target} = (${target} or 0) ${op} ${rhs}`);
      } else if (kind === 1) {
        const local = `v${i}_${random.range(0, 10000)}`;
        locals.push(local);
        lines.push(`local ${local} = ${random.range(0, 256)}`);
      } else if (kind === 2 && allMethods.length) {
        const args = Array.from({ length: random.range(0, Math.min(4, locals.length + 1)) }, () => locals.length && random.range(0, 100) < 70 ? locals[random.range(0, locals.length)] : String(random.range(0, 100)));
        lines.push(`${moduleName}[${allMethods[random.range(0, allMethods.length)]}](${args.join(', ')})`);
      } else if (kind === 3) {
        lines.push(`if ${locals.length ? `${locals[random.range(0, locals.length)]} ~= nil` : 'true'} then ${locals.length ? `${locals[random.range(0, locals.length)]} = ${random.range(0, 100)}` : ''} end`);
      } else if (kind === 4) {
        const counter = `i${i}_${random.range(0, 10000)}`;
        lines.push(`for ${counter} = 1, ${random.range(2, 10)} do ${locals.length ? `${locals[random.range(0, locals.length)]} = (${locals[random.range(0, locals.length)]} or 0) + ${counter}` : ''} end`);
      } else if (kind === 5) {
        const counter = `c${i}_${random.range(0, 10000)}`;
        locals.push(counter);
        lines.push(`local ${counter} = ${random.range(1, 8)}; repeat ${counter} = ${counter} - 1 until ${counter} <= 0`);
      } else {
        const local = `t${i}_${random.range(0, 10000)}`;
        locals.push(local);
        lines.push(`local ${local} = {}; ${local}[${random.range(1, 16)}] = ${locals[random.range(0, locals.length)]}`);
      }
    }
    if (random.range(0, 100) < 60) lines.push(`return ${Array.from({ length: random.range(1, Math.min(3, locals.length) + 1) }, () => locals[random.range(0, locals.length)]).join(', ')}`);
    return `[${name}] = function(${params.join(', ')})\n${lines.join('\n')}\nend`;
  }
  for (const name of fakeMethods) methods.push([fakeBody(name)]);
  methods.push([`[${entryName}] = function()\nreturn function(...)\n${topLevel}\nend\nend`]);
  for (let i = methods.length - 1; i > 0; i--) {
    const j = random.range(0, i + 1);
    [methods[i], methods[j]] = [methods[j], methods[i]];
  }
  const result = `local ${moduleName};\n${moduleName} = {\n${methods.map(([text]) => text).join(',\n')}\n};\nreturn ${moduleName}[${entryName}]()(...);`;
  parseLua(result);
  return result;
}
