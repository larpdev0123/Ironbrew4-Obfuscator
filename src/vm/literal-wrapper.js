import { decodeLuaString, tokenizeLua } from './lua-lexer.js';

function luaNumber(value) {
  if (!Number.isFinite(value)) throw new RangeError('Cannot emit a non-finite Lua number');
  return Object.is(value, -0) ? '-0' : String(value);
}

function rootNumberTokens(tokens) {
  const result = new Set();
  const blocks = [];
  let pendingLoop = false;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'keyword') {
      if (token.text === 'for' || token.text === 'while') {
        pendingLoop = true;
        continue;
      }
      if (token.text === 'function' || token.text === 'if' || token.text === 'repeat') {
        blocks.push(token.text);
        continue;
      }
      if (token.text === 'do') {
        blocks.push(pendingLoop ? 'loop' : 'do');
        pendingLoop = false;
        continue;
      }
      if (token.text === 'end') {
        blocks.pop();
        continue;
      }
      if (token.text === 'until') {
        blocks.pop();
        continue;
      }
    }
    if (token.type === 'number' && blocks.length === 0 && !pendingLoop) result.add(i);
  }
  return result;
}

/**
 * Apply the final source-level wrapper used by Ironbrew3: XOR-encrypted string
 * literals are retrieved from one byte table and root-level numbers are
 * reconstructed from packed varargs. Tokens generated here are deliberately
 * not revisited, matching the original two-pass AST rewrite.
 */
export function wrapLiterals(source, random, options = {}) {
  const tokens = tokenizeLua(source);
  const replacements = [];
  const stringMap = new Map();
  const allBytes = [];

  if (options.wrapStrings !== false) {
    for (const token of tokens) {
      if (token.type !== 'string') continue;
      const value = decodeLuaString(token.text);
      if (value.length === 1 && value[0] === 35) continue; // Lua's length operator: #
      const key = value.toString('base64');
      let entry = stringMap.get(key);
      if (!entry) {
        const xorKey = random.range(1, 254);
        const start = allBytes.length;
        const encrypted = Buffer.from(value.map((byte) => byte ^ xorKey));
        entry = { start, length: encrypted.length, xorKey };
        stringMap.set(key, entry);
        for (const byte of encrypted) allBytes.push(byte);
      }
      replacements.push({
        start: token.start,
        end: token.end,
        text: `GET_STRING(${entry.start + 1},${entry.length - 1},${entry.xorKey})`,
      });
    }
  }

  let numbers = [];
  if (options.pushNumbers !== false) {
    numbers = Array.from({ length: random.range(10, 20) }, () => random.range(-2147483647, 2147483647));
    const rootNumbers = rootNumberTokens(tokens);
    for (let i = 0; i < tokens.length; i++) {
      if (!rootNumbers.has(i)) continue;
      const token = tokens[i];
      const literal = Number(token.text);
      if (!Number.isFinite(literal)) throw new Error(`Cannot wrap non-finite number ${token.text}`);
      const index = random.int(numbers.length);
      const delta = literal - numbers[index];
      replacements.push({
        start: token.start,
        end: token.end,
        text: `((({...})[${index + 1}]) + ${luaNumber(delta)})`,
      });
    }
  }

  replacements.sort((a, b) => b.start - a.start);
  let body = source;
  for (const replacement of replacements) {
    body = body.slice(0, replacement.start) + replacement.text + body.slice(replacement.end);
  }

  const prefix = options.wrapStrings !== false ? `local function GET_STRING(start, count, key)
  local result = ""
  for i = start, start + count do
    local a = ALL_STRINGS_PARAMETER[i]
    local b = key
    local r, p = 0, 1
    while a > 0 or b > 0 do
      if a % 2 ~= b % 2 then r = r + p end
      a, b, p = math.floor(a / 2), math.floor(b / 2), p * 2
    end
    result = result .. string.char(r)
  end
  return result
end
` : '';
  const parameters = options.wrapStrings !== false ? 'ALL_STRINGS_PARAMETER, ...' : '...';
  const arguments_ = [
    options.wrapStrings !== false ? `{${allBytes.join(',')}}` : null,
    ...numbers,
  ].filter((value) => value !== null).join(',');
  return `return (function(${parameters})\n${prefix}${body}\nend)(${arguments_})`;
}
