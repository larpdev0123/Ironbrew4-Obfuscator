export class IronbrewError extends Error {
  constructor(message, options = {}) {
    super(message, options);
    this.name = 'IronbrewError';
    if (options.code !== undefined) this.code = options.code;
    if (options.details !== undefined) this.details = options.details;
  }
}

export class BytecodeError extends IronbrewError {
  constructor(message, options = {}) {
    super(message, { ...options, code: options.code ?? 'INVALID_BYTECODE' });
    this.name = 'BytecodeError';
  }
}

export class UnsupportedBytecodeError extends BytecodeError {
  constructor(version) {
    super(`Unsupported Luau bytecode version: ${version}`, { code: 'UNSUPPORTED_BYTECODE' });
    this.name = 'UnsupportedBytecodeError';
  }
}

export class CompilationError extends IronbrewError {
  constructor(message, options = {}) {
    super(message, { ...options, code: options.code ?? 'COMPILATION_FAILED' });
    this.name = 'CompilationError';
  }
}
