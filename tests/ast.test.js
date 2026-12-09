import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { parseLua, LuaParseError } from '../src/ast/parser.js';
import { printAst, printExpression } from '../src/ast/printer.js';
import { doStatementRewriter, identifierRewriter } from '../src/ast/rewriters.js';
import { generateOpaquePredicate } from '../src/ast/opaque.js';
import { controlFlowRewriter } from '../src/ast/control-flow.js';
import { modulizer } from '../src/ast/modulizer.js';
import { controlFlowFlattener } from '../src/ast/flattener.js';
import { Random } from '../src/random.js';
import { obfuscateOrThrow } from '../src/index.js';

const runtime = new URL('../tools/luau/luau', import.meta.url).pathname;

function execute(source) {
  const directory = mkdtempSync(join(tmpdir(), 'ironbrew4-ast-'));
  try {
    const file = join(directory, 'script.lua');
    writeFileSync(file, source);
    const result = spawnSync(runtime, [file], { encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('parser and printer round-trip Lua statements, expressions, functions and tables', () => {
  const source = `
local a, b = 1, 2
local t = { name = "value", [a + 1] = b, ... }
local function f(x, ...)
  if x > 0 then return t[x], ... elseif x == 0 then return nil else return false end
end
for i = 1, 10, 2 do a = a + i end
for k, v in pairs(t) do b = v end
while a > 0 do a = a - 1 end
repeat b = b + 1 until b > 4
do local c = 3 end
function t:method(x) return self[x] end
print(f(a), t:method(b))
`;
  assert.equal(printAst(parseLua(source)).length > 0, true);
  assert.equal(execute(printAst(parseLua(source))), execute(source));
});

test('parser rejects malformed input with a source location', () => {
  assert.throws(() => parseLua('local x ='), LuaParseError);
  assert.throws(() => parseLua('if true then'), LuaParseError);
});

test('identifier replacement is stable and replaces the bytecode marker', () => {
  const ast = parseLua('local x = STRLIST_INDEX + STRLIST_INDEX; local b = BYTECODE_STRING; local e = MAINPROTO_INDEX');
  const rewritten = identifierRewriter(ast, new Random('identifiers'), 'ABCD', 4);
  const output = printAst(rewritten);
  assert.match(output, /"[A-Za-z]+"/);
  assert.match(output, /"ABCD"/);
  assert.match(output, /5/);
  assert.doesNotMatch(output, /STRLIST_INDEX/);
});

test('do-statement pass only wraps eligible statements and is deterministic', () => {
  const source = 'local a = 1; print(a); if a == 1 then print(a) end';
  const first = parseLua(source);
  const second = parseLua(source);
  doStatementRewriter(first, new Random('do'));
  doStatementRewriter(second, new Random('do'));
  assert.equal(printAst(first), printAst(second));
  assert.equal(first.statements[0].type, 'LocalDecl');
  assert.equal(execute(printAst(first)), execute(source));
});

test('all opaque predicate strategies preserve their target values', () => {
  for (let seed = 0; seed < 100; seed++) {
    const random = new Random(`opaque-${seed}`);
    const value = seed % 2 ? -(seed + 1) : seed + 1;
    const expression = printExpression(generateOpaquePredicate(value, random, 15));
    assert.equal(execute(`print(${expression})`), `${value}\n`);
  }
});

test('control-flow rewriting preserves branch selection', () => {
  const source = 'local x = 1; if x == 1 then print("one") elseif x == 2 then print("two") else print("other") end';
  for (let seed = 0; seed < 10; seed++) {
    const ast = parseLua(source);
    controlFlowRewriter(ast, new Random(`cf-${seed}`));
    assert.equal(execute(printAst(ast)), 'one\n');
  }
});

test('modulizer preserves VM output', async () => {
  const vm = await obfuscateOrThrow('print("module")', { seed: 'module-input', watermark: false, pretty: true });
  const output = modulizer(parseLua(vm), new Random('module'));
  assert.equal(execute(output), 'module\n');
});

test('control-flow flattener and modulizer preserve chained VM execution', async () => {
  const vm = await obfuscateOrThrow('print("flattened")', { seed: 'flatten-input', watermark: false, pretty: true });
  const ast = parseLua(vm);
  controlFlowFlattener(ast, new Random('flatten'));
  const flattened = printAst(ast);
  const output = modulizer(parseLua(flattened), new Random('flatten-module'));
  assert.equal(execute(output), 'flattened\n');
});
