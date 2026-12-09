import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { tokenizeLua, decodeLuaString, minifyLua } from '../src/vm/lua-lexer.js';
import { preprocess } from '../src/preprocessor.js';
import { Random } from '../src/random.js';
import { serialize } from '../src/vm/serializer.js';
import { readModule } from '../src/bytecode/reader.js';
import { UnsupportedBytecodeError } from '../src/errors.js';
import { Module } from '../src/ir/module.js';
import { Prototype, Instruction } from '../src/ir/prototype.js';
import { Opcode } from '../src/ir/opcodes.js';
import {
  nilConstant,
  booleanConstant,
  numberConstant,
  luaString,
} from '../src/ir/constants.js';

test('lexer keeps comments and comment markers inside strings intact', () => {
  const source = 'local text = "a--b" -- ignored\nreturn text';
  const tokens = tokenizeLua(source);
  assert.equal(tokens.filter((token) => token.type === 'string').length, 1);
  assert.equal(decodeLuaString(tokens[3].text).toString(), 'a--b');
  assert.equal(minifyLua(source), 'local text="a--b" return text');
});

test('lexer decodes escapes and long strings', () => {
  assert.equal(decodeLuaString('"a\\065\\x42\\u{43}"').toString(), 'aABC');
  assert.equal(decodeLuaString('[=[\nhello\nworld]=]').toString(), 'hello\nworld');
  assert.equal(minifyLua('local x = 1 .. 2 -- x\nreturn x'), 'local x=1 .. 2 return x');
});

test('preprocessor supports ciphers, encodings, hashes, and literal-only arguments', () => {
  const source = `
    -- IB_CIPHER_ROT13("comment")
    local text = "IB_CIPHER_ROT13(\\"string\\")"
    print(IB_CIPHER_ROT13("Hello World"))
    print(IB_ENCODING_BASE64("Ironbrew4"))
    print(IB_HASH_MD5("abc"))
    print(IB_HASH_SHA512((("abc"))))
  `;
  const output = preprocess(source, { random: new Random('macro-unit') });
  assert.match(output, /Uryyb Jbeyq/);
  assert.match(output, /SXJvbmJyZXc0/);
  assert.match(output, /900150983CD24FB0D6963F7D28E17F72/);
  const sha512 = createHash('sha512').update('abc').digest('hex').toUpperCase();
  assert.ok(output.includes(sha512));
  assert.ok(output.includes('IB_CIPHER_ROT13("comment")'));
  assert.ok(output.includes('IB_CIPHER_ROT13(\\"string\\")'));
});

test('preprocessor accepts comments and redundant parentheses around literals', () => {
  const output = preprocess('return IB_CIPHER_ROT13(( -- comment\n ("abc") ))', {
    random: new Random('parentheses'),
  });
  assert.equal(output, 'return "nop"');
});

test('preprocessor rejects expressions and oversized encrypted numbers', () => {
  assert.throws(() => preprocess('IB_ENC_NUM(1 + 2)'), /Improper macro argument/);
  assert.throws(() => preprocess('IB_ENC_NUM(100000000)'), /Number too big/);
  assert.throws(() => preprocess('IB_HASH_SHA1(42)'), /expects a string/);
});

test('string encryption emits a self-contained Lua decoder', () => {
  const output = preprocess('return IB_ENCRYPT("hello")', { random: new Random('encrypt') });
  assert.match(output, /^return \(function\(ENCRYPTED\)/);
  assert.match(output, /string\.char\(ENCRYPTED\[i\] - rolling\)/);
});

test('xoshiro random generator is deterministic and stays within requested bounds', () => {
  const first = new Random('same-seed');
  const second = new Random('same-seed');
  for (let i = 0; i < 100; i++) assert.equal(first.nextUint32(), second.nextUint32());

  const random = new Random(new Uint8Array([1, 2, 3]));
  for (let i = 0; i < 1000; i++) {
    const value = random.int(Number.MAX_SAFE_INTEGER);
    assert.ok(Number.isSafeInteger(value));
    assert.ok(value >= 0 && value < Number.MAX_SAFE_INTEGER);
  }
});

test('bytecode reader rejects compiler errors and unsupported versions', () => {
  assert.throws(() => readModule(Buffer.from([0])), /compiler error message/);
  assert.throws(() => readModule(Buffer.from([7])), UnsupportedBytecodeError);
});

test('serializer emits the randomized register wire format', () => {
  const random = new Random('serializer');
  const module = new Module(random);
  module.constants.push(nilConstant(), booleanConstant(true), booleanConstant(false), numberConstant(-12.5), luaString(Buffer.from('x')));
  const prototype = new Prototype('main');
  prototype.parameterCount = 1;
  const load = new Instruction(Opcode.LOADN);
  load.A = 0;
  load.D = -1;
  const ret = new Instruction(Opcode.RETURN);
  ret.A = 0;
  ret.B = 1;
  prototype.instructions.push(load, ret);
  module.prototypes.push(prototype);
  module.allOpcodes.add(Opcode.LOADN);
  module.allOpcodes.add(Opcode.RETURN);
  module.prepareForLua();

  const virtualsByOpcode = new Map([
    [Opcode.LOADN, { enum: 7 }],
    [Opcode.RETURN, { enum: 9 }],
  ]);
  const hex = serialize(module, {
    constantsFirst: false,
    registerOrder: ['ENUM', 'D', 'A'],
    prototypeOrder: ['BASIC_INFORMATION', 'INSTRUCTIONS'],
    virtualsByOpcode,
  });
  assert.match(hex, /^[0-9A-F]+$/);
  assert.equal(hex.length % 2, 0);
  const bytes = Buffer.from(hex, 'hex');
  assert.equal(bytes[0], 1); // prototype count
  assert.equal(bytes[1], 1); // parameter count
  assert.equal(bytes[2], 2); // instruction count
  assert.equal(bytes.readInt32LE(3), 7); // first instruction enum
});
