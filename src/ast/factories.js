export const identifier = (name) => ({ type: 'Identifier', name });
export const number = (value) => ({ type: 'Literal', kind: 'number', text: String(value), value: Number(value) });
export const string = (value) => ({ type: 'Literal', kind: 'string', text: JSON.stringify(value) });
export const nil = () => ({ type: 'Literal', kind: 'nil', text: 'nil' });
export const boolean = (value) => ({ type: 'Literal', kind: 'boolean', text: String(value), value: Boolean(value) });
export const vararg = () => ({ type: 'Vararg' });
export const binary = (operator, left, right) => ({ type: 'Binary', operator, left, right });
export const unary = (operator, argument) => ({ type: 'Unary', operator, argument });
export const call = (callee, args = []) => ({ type: 'Call', callee, args });
export const member = (object, name) => ({ type: 'Member', object, name });
export const index = (object, key) => ({ type: 'Index', object, key });
export const table = (fields = []) => ({ type: 'Table', fields });
export const block = (statements = []) => ({ type: 'Block', statements });
export const localDecl = (names, values = []) => ({ type: 'LocalDecl', names, values });
export const assign = (targets, values) => ({ type: 'Assign', targets, values, operator: '=' });
export const callStatement = (expression) => ({ type: 'CallStatement', expression });
export const returnStatement = (values = []) => ({ type: 'Return', values });
export const ifStatement = (condition, body, elseBody = null) => ({
  type: 'If',
  clauses: [{ condition, body }],
  elseBody,
});
export const whileStatement = (condition, body) => ({ type: 'While', condition, body });
export const doStatement = (body) => ({ type: 'Do', body });
export const breakStatement = () => ({ type: 'Break' });
export const functionExpression = (params, body, vararg = false) => ({ type: 'Function', params, vararg, body });
