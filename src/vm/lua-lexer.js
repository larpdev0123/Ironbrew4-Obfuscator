const LONG_OPEN = /^\[(=*)\[/;
const KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function',
  'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true',
  'until', 'while', 'continue', 'type', 'export',
]);

function longBracketAt(source, index) {
  if (source[index] !== '[') return null;
  const match = LONG_OPEN.exec(source.slice(index));
  if (!match) return null;
  const openLength = match[0].length;
  const close = `]${match[1]}]`;
  const contentStart = index + openLength;
  let contentEnd = source.indexOf(close, contentStart);
  if (contentEnd < 0) throw new SyntaxError(`Unclosed long string at offset ${index}`);
  // Lua discards the first newline immediately following a long bracket.
  let content = source.slice(contentStart, contentEnd);
  if (content.startsWith('\r\n')) content = content.slice(2);
  else if (content.startsWith('\n') || content.startsWith('\r')) content = content.slice(1);
  return {
    text: source.slice(index, contentEnd + close.length),
    value: content,
    end: contentEnd + close.length,
    length: openLength,
  };
}

function readQuoted(source, start) {
  const quote = source[start];
  let index = start + 1;
  const bytes = [];
  const pushByte = (byte) => bytes.push(byte & 0xff);

  while (index < source.length) {
    const char = source[index++];
    if (char === quote) {
      return { text: source.slice(start, index), value: Buffer.from(bytes), end: index };
    }
    if (char !== '\\') {
      for (const byte of Buffer.from(char, 'utf8')) pushByte(byte);
      continue;
    }
    if (index >= source.length) throw new SyntaxError(`Unfinished escape at offset ${index - 1}`);
    const escaped = source[index++];
    switch (escaped) {
      case 'a': pushByte(7); break;
      case 'b': pushByte(8); break;
      case 'f': pushByte(12); break;
      case 'n': pushByte(10); break;
      case 'r': pushByte(13); break;
      case 't': pushByte(9); break;
      case 'v': pushByte(11); break;
      case '\\': pushByte(92); break;
      case '"': pushByte(34); break;
      case "'": pushByte(39); break;
      case '\n': pushByte(10); break;
      case '\r':
        if (source[index] === '\n') index++;
        pushByte(10);
        break;
      case 'z':
        while (index < source.length && /\s/.test(source[index])) index++;
        break;
      case 'x': {
        const digits = source.slice(index, index + 2);
        if (!/^[0-9a-fA-F]{2}$/.test(digits)) throw new SyntaxError(`Invalid hexadecimal escape at offset ${index - 2}`);
        pushByte(Number.parseInt(digits, 16));
        index += 2;
        break;
      }
      case 'u': {
        if (source[index] !== '{') throw new SyntaxError(`Invalid Unicode escape at offset ${index - 2}`);
        const close = source.indexOf('}', index + 1);
        if (close < 0) throw new SyntaxError(`Unclosed Unicode escape at offset ${index - 2}`);
        const digits = source.slice(index + 1, close);
        if (!/^[0-9a-fA-F]+$/.test(digits)) throw new SyntaxError(`Invalid Unicode escape at offset ${index - 2}`);
        const codePoint = Number.parseInt(digits, 16);
        if (codePoint > 0x10ffff) throw new SyntaxError(`Unicode escape out of range at offset ${index - 2}`);
        for (const byte of Buffer.from(String.fromCodePoint(codePoint), 'utf8')) pushByte(byte);
        index = close + 1;
        break;
      }
      default:
        if (/[0-9]/.test(escaped)) {
          let digits = escaped;
          while (digits.length < 3 && /[0-9]/.test(source[index] ?? '')) digits += source[index++];
          const byte = Number.parseInt(digits, 10);
          if (byte > 255) throw new SyntaxError(`Decimal escape out of range at offset ${index - digits.length - 2}`);
          pushByte(byte);
        } else {
          // Lua accepts escaping otherwise-invalid punctuation in some versions.
          pushByte(escaped.charCodeAt(0));
        }
    }
  }
  throw new SyntaxError(`Unclosed string at offset ${start}`);
}

function readNumber(source, start) {
  const rest = source.slice(start);
  // Luau accepts hexadecimal numerals (including a binary exponent), decimal
  // fractions, and scientific notation. Keep the original spelling for output.
  const match = /^(?:0[xX](?:[0-9a-fA-F]+(?:\.[0-9a-fA-F]*)?|\.[0-9a-fA-F]+)(?:[pP][+-]?[0-9]+)?|0[bB][01]+|(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(rest);
  if (!match) return null;
  return match[0];
}

const OPERATORS = [
  '...', '..=', '//=', '<<=', '>>=', '==', '~=', '<=', '>=', '::', '->',
  '..', '//', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '^=', '&&', '||',
];

/** Tokenize Lua/Luau source without interpreting it as JavaScript. */
export function tokenizeLua(source) {
  if (typeof source !== 'string') throw new TypeError('Lua source must be a string');
  const tokens = [];
  let index = 0;
  let line = 1;

  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      if (char === '\n' || (char === '\r' && source[index + 1] !== '\n')) line++;
      index++;
      continue;
    }

    const start = index;
    if (char === '-' && source[index + 1] === '-') {
      const long = longBracketAt(source, index + 2);
      if (long) {
        index = long.end;
        line += (long.text.match(/\r\n|\r|\n/g) ?? []).length;
      } else {
        index += 2;
        while (index < source.length && source[index] !== '\n' && source[index] !== '\r') index++;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      const string = readQuoted(source, index);
      tokens.push({ type: 'string', text: string.text, value: string.value, start, end: string.end, line });
      line += (string.text.match(/\r\n|\r|\n/g) ?? []).length;
      index = string.end;
      continue;
    }

    if (char === '[') {
      const long = longBracketAt(source, index);
      if (long) {
        tokens.push({ type: 'string', text: long.text, value: Buffer.from(long.value, 'utf8'), start, end: long.end, line });
        line += (long.text.match(/\r\n|\r|\n/g) ?? []).length;
        index = long.end;
        continue;
      }
    }

    if (/[A-Za-z_]/.test(char)) {
      index++;
      while (index < source.length && /[A-Za-z0-9_]/.test(source[index])) index++;
      const text = source.slice(start, index);
      tokens.push({ type: KEYWORDS.has(text) ? 'keyword' : 'identifier', text, start, end: index, line });
      continue;
    }

    if (/[0-9]/.test(char) || (char === '.' && /[0-9]/.test(source[index + 1] ?? ''))) {
      const number = readNumber(source, index);
      if (!number) throw new SyntaxError(`Invalid number at offset ${index}`);
      index += number.length;
      tokens.push({ type: 'number', text: number, start, end: index, line });
      continue;
    }

    const operator = OPERATORS.find((candidate) => source.startsWith(candidate, index));
    if (operator) {
      index += operator.length;
      tokens.push({ type: 'symbol', text: operator, start, end: index, line });
      continue;
    }
    if ('+-*/%^#&~|<>=(){}[];:, .'.includes(char)) {
      index++;
      tokens.push({ type: 'symbol', text: char, start, end: index, line });
      continue;
    }
    throw new SyntaxError(`Unexpected character ${JSON.stringify(char)} at offset ${index}`);
  }
  return tokens;
}

export function decodeLuaString(text) {
  if (typeof text !== 'string') throw new TypeError('Expected a Lua string token');
  const first = text[0];
  if (first === '"' || first === "'") return readQuoted(text, 0).value;
  if (first === '[') {
    const long = longBracketAt(text, 0);
    if (long && long.end === text.length) return Buffer.from(long.value, 'utf8');
  }
  throw new SyntaxError('Expected a Lua string literal');
}

function needsSpace(left, right) {
  const a = left.text;
  const b = right.text;
  if (/[A-Za-z0-9_]$/.test(a) && /^[A-Za-z0-9_]/.test(b)) return true;
  if (left.type === 'string' && (right.type === 'keyword' || right.type === 'identifier')) return true;
  if ((a.endsWith('-') && b.startsWith('-'))
    || (a.endsWith('+') && b.startsWith('+'))
    || (a.endsWith('/') && b.startsWith('/'))
    || (a.endsWith('*') && b.startsWith('*'))
    || (a.endsWith('.') && (b.startsWith('.') || right.type === 'number'))
    || (a.endsWith('=') && b.startsWith('='))
    || (a.endsWith('~') && b.startsWith('='))) return true;
  // 1..2 is malformed Lua; 1 .. 2 and 1. .. 2 are unambiguous.
  if (left.type === 'number' && (b.startsWith('.') || (a.endsWith('.') && right.type === 'number'))) return true;
  return false;
}

/** Conservative whitespace/comment minifier that preserves Lua token boundaries. */
export function minifyLua(source) {
  const tokens = tokenizeLua(source);
  let output = '';
  let previous = null;
  for (const token of tokens) {
    if (previous && needsSpace(previous, token)) output += ' ';
    output += token.text;
    previous = token;
  }
  return output;
}
