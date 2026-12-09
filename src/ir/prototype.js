import { Instruction } from './instruction.js';

export class Prototype {
  constructor(debugName = 'anonymous') {
    this.debugName = debugName;
    this.instructions = [];
    this.parameterCount = 0;
    this.upvalueCount = 0;
    this.maxStackSize = 0;
    this.isVararg = true;
  }

  indexOf(instruction) {
    return this.instructions.indexOf(instruction);
  }
}

export { Instruction };
