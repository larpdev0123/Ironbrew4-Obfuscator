export const ConstantType = Object.freeze({
  NIL: 'Nil',
  BOOLEAN: 'Boolean',
  NUMBER: 'Number',
  STRING_REF: 'StringRef',
  IMPORT_REF: 'ImportRef',
  TABLE: 'Table',
  CLOSURE_REF: 'ClosureRef',
  STRING: 'String',
  ENCRYPTED_STRING: 'EncryptedString',
});

export function nilConstant() {
  return { kind: ConstantType.NIL, value: null, removed: false, truthful: false };
}

export function booleanConstant(value) {
  return { kind: ConstantType.BOOLEAN, value: Boolean(value), removed: false, truthful: Boolean(value) };
}

export function numberConstant(value) {
  // The original IR normalises numeric zero to negative zero.
  const normalised = value === 0 ? -0 : value;
  return { kind: ConstantType.NUMBER, value: normalised, removed: false, truthful: true };
}

export function stringRef(ref) {
  return { kind: ConstantType.STRING_REF, ref, removed: false, truthful: true };
}

export function importRef(ref) {
  return { kind: ConstantType.IMPORT_REF, ref, removed: false, truthful: true };
}

export function tableConstant(keys) {
  return { kind: ConstantType.TABLE, keys, removed: false, truthful: true };
}

export function closureRef(ref) {
  return { kind: ConstantType.CLOSURE_REF, ref, removed: false, truthful: true };
}

export function luaString(bytes) {
  return { kind: ConstantType.STRING, value: bytes, removed: false, truthful: true };
}

export function encryptedString(bytes) {
  return { kind: ConstantType.ENCRYPTED_STRING, value: bytes, removed: false, truthful: true };
}

export function constantKey(constant) {
  switch (constant.kind) {
    case ConstantType.NIL:
      return 'nil';
    case ConstantType.BOOLEAN:
      return `boolean:${constant.value}`;
    case ConstantType.NUMBER:
      return `number:${Object.is(constant.value, -0) ? '-0' : constant.value}`;
    case ConstantType.STRING:
    case ConstantType.ENCRYPTED_STRING:
      return `string:${Buffer.from(constant.value).toString('base64')}`;
    default:
      return constant;
  }
}
