import { AuxValue } from '../ir/instruction.js';
import { Opcode, TypeMapping } from '../ir/opcodes.js';

export class SoftInstruction {
  constructor(data = 0) {
    this.data = data >>> 0;
    this.opcode = this.data & 0xff;
    this.A = 0;
    this.B = 0;
    this.C = 0;
    this.D = 0;
    this.E = 0;
    this.pc = 0;
    this.auxValues = [];
    this.constantImports = [];
    this.jumpReference = null;
    this.backReferences = [];
    this.constantReference = null;
    this.prototypeReference = null;
    this.preprocessForLoopForFunction = false;

    const mapping = TypeMapping[this.opcode];
    if (!mapping) return;
    switch (mapping.opMode) {
      case 'A':
        this.A = (this.data >>> 8) & 0xff;
        break;
      case 'AB':
        this.A = (this.data >>> 8) & 0xff;
        this.B = (this.data >>> 16) & 0xff;
        break;
      case 'ABC':
        this.A = (this.data >>> 8) & 0xff;
        this.B = (this.data >>> 16) & 0xff;
        this.C = (this.data >>> 24) & 0xff;
        break;
      case 'AD': {
        this.A = (this.data >>> 8) & 0xff;
        const value = (this.data >>> 16) & 0xffff;
        this.D = value < 0x8000 ? value : value - 0x10000;
        break;
      }
      case 'AE': {
        const value = (this.data >>> 8) & 0xffffff;
        this.E = value < 0x800000 ? value : value - 0x1000000;
        break;
      }
      default:
        break;
    }
  }

  isExtended() {
    return Boolean(TypeMapping[this.opcode]?.usesAux);
  }
}

export class SoftPrototype {
  constructor() {
    this.maxStackSize = 0;
    this.parameterCount = 0;
    this.upvalueCount = 0;
    this.isVararg = true;
    this.constants = [];
    this.instructions = [];
    this.prototypeList = [];
    this.instructionMapping = new Map();
    this.lineDefined = 0;
    this.debugName = 0;
    this.name = 'anonymous';
    this.localList = [];
    this.upvalueList = [];
    this.debugInfo = null;
  }
}

export class SoftModule {
  constructor() {
    this.strings = [];
    this.prototypes = [];
    this.entryPoint = 0;
  }
}

export { AuxValue, Opcode };
