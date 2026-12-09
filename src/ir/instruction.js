export class Instruction {
  constructor(opcode = 0) {
    this.opcode = opcode;
    this.A = 0;
    this.B = 0;
    this.C = 0;
    this.D = 0;
    this.writeOverride = null;
    this.enumOverride = null;
    this.auxValues = null;
    this.jumpReference = null;
    this.backReferences = [];
    this.auxJumpReferences = null;
    this.constantReference = null;
    this.constantImports = null;
    this.prototypeReference = null;
    this.source = null;
    this.virtualRef = null;
    this.mutated = false;
  }
}

export class AuxValue {
  constructor(value = 0) {
    this.value = value >>> 0;
  }
}
