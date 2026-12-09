import { createHash } from 'node:crypto';
import { tokenizeLua, decodeLuaString } from './vm/lua-lexer.js';
import { createRandom } from './random.js';

function luaQuote(value) {
  let output = '"';
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    switch (code) {
      case 92: output += '\\\\'; break;
      case 34: output += '\\"'; break;
      case 10: output += '\\n'; break;
      case 13: output += '\\r'; break;
      case 9: output += '\\t'; break;
      default:
        if (code < 32 || code === 127) output += `\\${String(code).padStart(3, '0')}`;
        else output += value[index];
    }
  }
  return `${output}"`;
}

function hash(value, algorithm) {
  return createHash(algorithm).update(Buffer.from(value, 'ascii')).digest('hex').toUpperCase();
}

function rot13(value) {
  return value.replace(/[a-zA-Z]/g, (char) => {
    const code = char.charCodeAt(0);
    const base = code >= 97 ? 97 : 65;
    return String.fromCharCode((code - base + 13) % 26 + base);
  });
}

function encryptString(value, random) {
  const key = random.range(500, 1000);
  const key2 = random.range(50, 250);
  const key3 = random.range(50, 250);
  const key4 = random.range(50, 250);
  const key5 = random.range(50, 250);
  const key6 = random.range(1000, 2000);
  const key7 = random.range(1000, 2000);
  const key8 = random.range(-25, 25);
  let rollingKey = key;
  let roller = key2;
  let unroller = key3;
  let positive = key4;
  let negative = key5;
  let low = key6;
  let high = key7;
  let phantom = key8;
  const encrypted = [];
  for (const byte of Buffer.from(value, 'latin1')) {
    rollingKey += roller;
    rollingKey -= unroller;
    if (rollingKey > 0) rollingKey -= positive;
    if (rollingKey < 0) rollingKey += negative;
    if (rollingKey < -1000) rollingKey += low;
    else if (rollingKey > 2000) rollingKey -= high;
    if (rollingKey === 0) {
      roller += phantom;
      unroller += phantom;
      positive += phantom;
      negative += phantom;
      low += phantom;
      high += phantom;
      phantom += phantom;
    }
    encrypted.push(byte + rollingKey);
  }
  return `(function(ENCRYPTED)
  local rolling = ${key}
  local roller = ${key2}
  local unroller = ${key3}
  local positive = ${key4}
  local negative = ${key5}
  local low = ${key6}
  local high = ${key7}
  local phantom = ${key8}
  local result = ""
  for i = 1, #ENCRYPTED do
    rolling = rolling + roller - unroller
    if rolling > 0 then rolling = rolling - positive end
    if rolling < 0 then rolling = rolling + negative end
    if rolling < -1000 then rolling = rolling + low elseif rolling > 2000 then rolling = rolling - high end
    if rolling == 0 then
      roller = roller + phantom
      unroller = unroller + phantom
      positive = positive + phantom
      negative = negative + phantom
      low = low + phantom
      high = high + phantom
      phantom = phantom + phantom
    end
    result = result .. string.char(ENCRYPTED[i] - rolling)
  end
  return result
end)({${encrypted.join(',')}})`;
}

function encryptNumber(value, random) {
  if (!Number.isFinite(value)) throw new Error('Number too big to encrypt with IB_ENC_NUM');
  if ((value !== Math.floor(value) && Math.abs(value) > 9999999.9999999)
    || (value === Math.floor(value) && Math.abs(value) > 99999999)) {
    throw new Error('Number too big to encrypt with IB_ENC_NUM');
  }
  // The C# S-box uses a non-negative remainder. Encrypting the magnitude and
  // applying the sign afterwards preserves negative literals without allowing
  // Lua's floor-modulo semantics to leak into the decrypted value.
  if (value < 0) return `-${encryptNumber(-value, random)}`;
  if (Object.is(value, -0)) return '-0';

  const scale = 100000000;
  const key = random.range(1000, 5000);
  const sbox = random.bytes(256);
  const sboxKey = 255;
  const big = Math.floor(value * scale + 0.5);
  let left = Math.floor(big / scale);
  let right = big % scale;
  for (let i = 1; i <= 16; i++) {
    const sval = sbox[right % 128];
    const f = (sval * (key + i) + i * 98765) % scale;
    const temp = right;
    right = (left + f) % scale;
    left = temp;
  }
  const encrypted = Math.floor(left * scale + right);
  const fields = Array.from(sbox, (byte) => byte + sboxKey).join(',');
  const integer = value === Math.floor(value);
  return `(function()
  local S = {${fields}}
  local scale = ${scale}
  local big_num = math.floor(${encrypted} + 0.5)
  local L = math.floor(big_num / scale)
  local R = big_num - L * scale
  for i = 16, 1, -1 do
    local s_val = S[(math.floor(L % 128)) + 1] - ${sboxKey}
    local f = (s_val * (${key} + i) + (i * 98765)) % scale
    local temp = L
    L = (R - f) % scale
    if L < 0 then L = L + scale end
    R = temp
  end
  local final = (L * scale + R) / scale
  return ${integer ? 'math.floor(final)' : 'final'}
end)()`;
}

function parseArgument(tokens, start, end) {
  let inner = tokens.slice(start + 1, end).filter((token) => token.type !== 'comment');
  // Loretta's GetInnerExpression accepts any number of redundant parentheses
  // around the single literal argument. Mirror that compatibility behavior.
  while (inner.length >= 2 && inner[0].text === '(' && inner.at(-1).text === ')') {
    let depth = 0;
    let wrapsWholeArgument = true;
    for (let i = 0; i < inner.length; i++) {
      if (inner[i].text === '(') depth++;
      else if (inner[i].text === ')') depth--;
      if (depth === 0 && i < inner.length - 1) {
        wrapsWholeArgument = false;
        break;
      }
    }
    if (!wrapsWholeArgument || depth !== 0) break;
    inner = inner.slice(1, -1);
  }
  if (inner.length === 1 && inner[0].type === 'string') {
    return { type: 'string', value: decodeLuaString(inner[0].text).toString('latin1') };
  }
  if (inner.length === 1 && inner[0].type === 'number') {
    return { type: 'number', value: Number(inner[0].text) };
  }
  if (inner.length === 2 && inner[0].text === '-' && inner[1].type === 'number') {
    return { type: 'number', value: -Number(inner[1].text) };
  }
  throw new Error('Improper macro argument; expected one literal');
}

export function preprocess(source, options = {}) {
  const random = options.random ?? createRandom(options.seed);
  const tokens = tokenizeLua(source);
  const replacements = [];
  const macros = new Set(['IB_ENCRYPT', 'IB_ENC_NUM', 'IB_CIPHER_ROT13', 'IB_ENCODING_BASE64', 'IB_HASH_MD5', 'IB_HASH_SHA1', 'IB_HASH_SHA256', 'IB_HASH_SHA384', 'IB_HASH_SHA512']);

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type !== 'identifier' || !macros.has(token.text)) continue;
    if (tokens[i + 1]?.text !== '(') continue;
    let depth = 0;
    let end = i + 1;
    for (; end < tokens.length; end++) {
      if (tokens[end].text === '(') depth++;
      else if (tokens[end].text === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    if (end >= tokens.length) throw new Error(`Unclosed macro call: ${token.text}`);
    const argument = parseArgument(tokens, i + 1, end);
    let replacement;
    switch (token.text) {
      case 'IB_ENCRYPT':
        if (argument.type !== 'string') throw new Error('IB_ENCRYPT expects a string');
        replacement = encryptString(argument.value, random);
        break;
      case 'IB_ENC_NUM':
        if (argument.type !== 'number') throw new Error('IB_ENC_NUM expects a number');
        replacement = encryptNumber(argument.value, random);
        break;
      case 'IB_CIPHER_ROT13':
        if (argument.type !== 'string') throw new Error('IB_CIPHER_ROT13 expects a string');
        replacement = luaQuote(rot13(argument.value));
        break;
      case 'IB_ENCODING_BASE64':
        if (argument.type !== 'string') throw new Error('IB_ENCODING_BASE64 expects a string');
        replacement = luaQuote(Buffer.from(argument.value, 'ascii').toString('base64'));
        break;
      case 'IB_HASH_MD5':
      case 'IB_HASH_SHA1':
      case 'IB_HASH_SHA256':
      case 'IB_HASH_SHA384':
      case 'IB_HASH_SHA512': {
        if (argument.type !== 'string') throw new Error(`${token.text} expects a string`);
        const algorithm = token.text.slice('IB_HASH_'.length).toLowerCase();
        replacement = luaQuote(hash(argument.value, algorithm));
        break;
      }
    }
    replacements.push({ start: token.start, end: tokens[end].end, text: replacement });
    i = end;
  }

  replacements.sort((a, b) => b.start - a.start);
  let output = source;
  for (const replacement of replacements) {
    output = output.slice(0, replacement.start) + replacement.text + output.slice(replacement.end);
  }
  return output;
}
