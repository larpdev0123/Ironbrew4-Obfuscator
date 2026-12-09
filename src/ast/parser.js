import { tokenizeLua } from '../vm/lua-lexer.js';

const BINARY_PRECEDENCE = new Map([
  ['or', 1], ['and', 2],
  ['==', 3], ['~=', 3], ['<', 3], ['>', 3], ['<=', 3], ['>=', 3],
  ['..', 4],
  ['+', 5], ['-', 5],
  ['*', 6], ['/', 6], ['//', 6], ['%', 6],
  ['^', 8],
]);
const RIGHT_ASSOCIATIVE = new Set(['..', '^']);
const UNARY = new Set(['-', 'not', '#']);
const BLOCK_END = new Set(['end', 'else', 'elseif', 'until']);

export class LuaParseError extends Error {
  constructor(message, token) {
    super(`${message} at line ${token?.line ?? '?'} (offset ${token?.start ?? '?'})`);
    this.name = 'LuaParseError';
    this.token = token;
  }
}

export class Parser {
  constructor(source) {
    this.source = source;
    this.tokens = tokenizeLua(source);
    this.serial = 0;
    this.index = 0;
  }

  peek(offset = 0) {
    return this.tokens[this.index + offset];
  }

  get done() {
    return this.index >= this.tokens.length;
  }

  at(text) {
    return !this.done && this.peek().text === text;
  }

  match(text) {
    if (!this.at(text)) return false;
    this.index++;
    return true;
  }

  consume(text) {
    if (!this.match(text)) this.error(this.peek(), `Expected '${text}'`);
    return this.tokens[this.index - 1];
  }

  error(token, message) {
    throw new LuaParseError(message, token);
  }

  identifier(allowTypeKeyword = false) {
    const token = this.peek();
    if (!token || (token.type !== 'identifier' && !(allowTypeKeyword && token.text === 'type'))) {
      this.error(token, 'Expected identifier');
    }
    this.index++;
    return { type: 'Identifier', name: token.text, token };
  }

  parse() {
    const body = this.parseBlock(new Set());
    if (!this.done) this.error(this.peek(), `Unexpected token '${this.peek().text}'`);
    return body;
  }

  parseBlock(stopWords) {
    const statements = [];
    while (!this.done && !stopWords.has(this.peek().text)) {
      if (this.match(';')) continue;
      statements.push(this.parseStatement());
    }
    return { type: 'Block', statements, id: this.serial++ };
  }

  parseStatement() {
    const token = this.peek();
    if (!token) this.error(token, 'Expected statement');

    if (this.match('local')) return this.parseLocal();
    if (this.match('function')) return this.parseFunctionDeclaration(this.tokens[this.index - 1]);
    if (this.match('if')) return this.parseIf();
    if (this.match('while')) return this.parseWhile();
    if (this.match('repeat')) return this.parseRepeat();
    if (this.match('for')) return this.parseFor();
    if (this.match('do')) {
      const body = this.parseBlock(new Set(['end']));
      this.consume('end');
      return { type: 'Do', body };
    }
    if (this.match('return')) {
      const values = [];
      if (!this.done && !BLOCK_END.has(this.peek().text) && !this.at(';')) {
        values.push(this.parseExpression());
        while (this.match(',')) values.push(this.parseExpression());
      }
      return { type: 'Return', values };
    }
    if (this.match('break')) return { type: 'Break' };
    if (this.match('continue')) return { type: 'Continue' };

    const first = this.parseExpression();
    if (this.at(',') || this.at('=') || this.at('+=') || this.at('-=') || this.at('*=') || this.at('/=') || this.at('//=') || this.at('%=') || this.at('^=') || this.at('..=')) {
      const targets = [first];
      while (this.match(',')) targets.push(this.parseExpression());
      const operator = this.peek().text;
      this.index++;
      if (operator !== '=') this.error(token, 'Compound assignments are not supported by the AST parser');
      const values = [this.parseExpression()];
      while (this.match(',')) values.push(this.parseExpression());
      return { type: 'Assign', targets, values, operator: '=', id: this.serial++ };
    }
    if (first.type !== 'Call') this.error(token, 'Expected assignment or function call');
      return { type: 'CallStatement', expression: first, id: this.serial++ };
  }

  parseLocal() {
    if (this.match('function')) {
      const name = this.identifier();
      const fn = this.parseFunctionBody();
      return { type: 'LocalFunction', name: name.name, params: fn.params, vararg: fn.vararg, body: fn.body };
    }
    const names = [this.identifier().name];
    while (this.match(',')) names.push(this.identifier().name);
    const values = [];
    if (this.match('=')) {
      values.push(this.parseExpression());
      while (this.match(',')) values.push(this.parseExpression());
    }
    return { type: 'LocalDecl', names, values, id: this.serial++ };
  }

  parseFunctionDeclaration() {
    const name = this.identifier(true);
    let target = name;
    while (this.match('.') || this.match(':')) {
      const separator = this.tokens[this.index - 1].text;
      const member = this.identifier(true).name;
      target = separator === '.' ? { type: 'Member', object: target, name: member } : { type: 'MethodDefinition', object: target, method: member };
    }
    const fn = this.parseFunctionBody();
    return { type: 'FunctionDeclaration', target, params: fn.params, vararg: fn.vararg, body: fn.body };
  }

  parseFunctionBody() {
    this.consume('(');
    const params = [];
    let vararg = false;
    if (!this.at(')')) {
      if (this.match('...')) vararg = true;
      else {
        params.push(this.identifier().name);
        while (this.match(',')) {
          if (this.match('...')) {
            vararg = true;
            break;
          }
          params.push(this.identifier().name);
        }
      }
    }
    this.consume(')');
    const body = this.parseBlock(new Set(['end']));
    this.consume('end');
    return { params, vararg, body };
  }

  parseIf() {
    const clauses = [];
    const condition = this.parseExpression();
    this.consume('then');
    clauses.push({ condition, body: this.parseBlock(new Set(['elseif', 'else', 'end'])) });
    while (this.match('elseif')) {
      const elseifCondition = this.parseExpression();
      this.consume('then');
      clauses.push({ condition: elseifCondition, body: this.parseBlock(new Set(['elseif', 'else', 'end'])) });
    }
    let elseBody = null;
    if (this.match('else')) {
      elseBody = this.parseBlock(new Set(['end']));
    }
    this.consume('end');
    return { type: 'If', clauses, elseBody };
  }

  parseWhile() {
    const condition = this.parseExpression();
    this.consume('do');
    const body = this.parseBlock(new Set(['end']));
    this.consume('end');
    return { type: 'While', condition, body };
  }

  parseRepeat() {
    const body = this.parseBlock(new Set(['until']));
    this.consume('until');
    const condition = this.parseExpression();
    return { type: 'Repeat', body, condition };
  }

  parseFor() {
    const names = [this.identifier().name];
    if (this.match('=')) {
      const start = this.parseExpression();
      this.consume(',');
      const limit = this.parseExpression();
      let step = null;
      if (this.match(',')) step = this.parseExpression();
      this.consume('do');
      const body = this.parseBlock(new Set(['end']));
      this.consume('end');
      return { type: 'NumericFor', name: names[0], start, limit, step, body };
    }
    while (this.match(',')) names.push(this.identifier().name);
    this.consume('in');
    const values = [this.parseExpression()];
    while (this.match(',')) values.push(this.parseExpression());
    this.consume('do');
    const body = this.parseBlock(new Set(['end']));
    this.consume('end');
    return { type: 'GenericFor', names, values, body };
  }

  parseExpressionList() {
    const values = [this.parseExpression()];
    while (this.match(',')) values.push(this.parseExpression());
    return values;
  }

  parseExpression(minimumPrecedence = 1) {
    let left;
    const token = this.peek();
    if (token && UNARY.has(token.text)) {
      this.index++;
      left = { type: 'Unary', operator: token.text, argument: this.parseExpression(7) };
    } else {
      left = this.parseSuffixedExpression();
    }

    while (!this.done) {
      const operator = this.peek().text;
      const precedence = BINARY_PRECEDENCE.get(operator);
      if (precedence === undefined || precedence < minimumPrecedence) break;
      this.index++;
      const nextMinimum = RIGHT_ASSOCIATIVE.has(operator) ? precedence : precedence + 1;
      const right = this.parseExpression(nextMinimum);
      left = { type: 'Binary', operator, left, right };
    }
    return left;
  }

  parseSuffixedExpression() {
    return this.parseSuffixedExpressionFrom(this.parsePrimary());
  }

  parseSuffixedExpressionFrom(expression) {
    while (!this.done) {
      if (this.match('.')) {
        const name = this.identifier(true).name;
        expression = { type: 'Member', object: expression, name };
      } else if (this.match('[')) {
        const key = this.parseExpression();
        this.consume(']');
        expression = { type: 'Index', object: expression, key };
      } else if (this.at(':') && this.peek(1)?.type === 'identifier' && this.peek(2)?.text === '(') {
        this.index++;
        const method = this.identifier(true).name;
        const args = this.parseArguments();
        expression = { type: 'Call', callee: expression, args, method };
      } else if (this.at('(') || this.at('{') || this.peek()?.type === 'string') {
        const args = this.parseArguments();
        expression = { type: 'Call', callee: expression, args };
      } else {
        break;
      }
    }
    return expression;
  }

  parseArguments() {
    if (this.match('(')) {
      const args = [];
      if (!this.at(')')) args.push(...this.parseExpressionList());
      this.consume(')');
      return args;
    }
    if (this.at('{')) return [this.parsePrimary()];
    if (this.peek()?.type === 'string') return [this.parsePrimary()];
    this.error(this.peek(), 'Expected function arguments');
  }

  parsePrimary() {
    const token = this.peek();
    if (!token) this.error(token, 'Expected expression');
    if (token.type === 'number') {
      this.index++;
      return { type: 'Literal', kind: 'number', text: token.text, value: Number(token.text) };
    }
    if (token.type === 'string') {
      this.index++;
      return { type: 'Literal', kind: 'string', text: token.text };
    }
    if (this.match('nil')) return { type: 'Literal', kind: 'nil', text: 'nil' };
    if (this.match('true')) return { type: 'Literal', kind: 'boolean', text: 'true', value: true };
    if (this.match('false')) return { type: 'Literal', kind: 'boolean', text: 'false', value: false };
    if (this.match('...')) return { type: 'Vararg' };
    if (this.match('function')) {
      const fn = this.parseFunctionBody();
      return { type: 'Function', params: fn.params, vararg: fn.vararg, body: fn.body };
    }
    if (this.match('(')) {
      const expression = this.parseExpression();
      this.consume(')');
      return { type: 'Parenthesized', expression };
    }
    if (this.match('{')) return this.parseTable();
    if (token.type === 'identifier' || token.text === 'type') return this.identifier(true);
    this.error(token, `Unexpected token '${token.text}' in expression`);
  }

  parseTable() {
    const fields = [];
    while (!this.at('}')) {
      if (this.done) this.error(this.peek(), 'Unclosed table constructor');
      let key = null;
      if (this.match('[')) {
        key = this.parseExpression();
        this.consume(']');
        this.consume('=');
        fields.push({ key, value: this.parseExpression() });
      } else if (this.peek()?.type === 'identifier' && this.peek(1)?.text === '=') {
        const name = this.identifier().name;
        this.consume('=');
        fields.push({ key: { type: 'Literal', kind: 'string', text: JSON.stringify(name) }, value: this.parseExpression(), named: true });
      } else {
        fields.push({ key: null, value: this.parseExpression() });
      }
      if (!this.match(',') && !this.match(';')) break;
    }
    this.consume('}');
    return { type: 'Table', fields };
  }
}

export function parseLua(source) {
  return new Parser(source).parse();
}
