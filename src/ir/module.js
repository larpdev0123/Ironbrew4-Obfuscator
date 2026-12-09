import { constantKey } from './constants.js';
import { Opcode } from './opcodes.js';

export class Module {
  constructor(random) {
    this.constants = [];
    this.prototypes = [];
    this.entryPoint = 0;
    this.allOpcodes = new Set();
    this.constantsMap = new Map();
    this.nilConstantIndex = null;
    this.random = random;
  }

  getConstant(value, emit) {
    const key = constantKey(value);
    if (value.kind === 'Nil') {
      if (this.nilConstantIndex !== null) return this.nilConstantIndex;
      const index = emit(value);
      this.nilConstantIndex = index;
      return index;
    }
    if (this.constantsMap.has(key)) return this.constantsMap.get(key);
    const index = emit(value);
    this.constantsMap.set(key, index);
    return index;
  }

  shuffle() {
    this.random.shuffle(this.constants);
    const initialPrototype = this.prototypes[this.entryPoint];
    this.random.shuffle(this.prototypes);
    this.entryPoint = this.prototypes.indexOf(initialPrototype);
    // Shuffling invalidates cached constant locations.
    this.constantsMap.clear();
    this.nilConstantIndex = null;
  }

  prepareForLua() {
    for (const prototype of this.prototypes) {
      for (const instruction of prototype.instructions) {
        switch (instruction.opcode) {
          case Opcode.NEWCLOSURE:
          case Opcode.NEWCLOSURENOUPS:
            instruction.D = this.prototypes.indexOf(instruction.prototypeReference) + 1;
            break;

          case Opcode.GETGLOBAL:
          case Opcode.SETGLOBAL:
          case Opcode.LOADK:
            instruction.D = this.constants.indexOf(instruction.constantReference) + 1;
            break;

          case Opcode.GETTABLEKS:
          case Opcode.SETTABLEKS:
          case Opcode.NAMECALL:
            instruction.auxValues[0].value = this.constants.indexOf(instruction.constantReference) + 1;
            break;

          case Opcode.SUBRK:
          case Opcode.DIVRK:
            instruction.B = this.constants.indexOf(instruction.constantReference) + 1;
            break;

          case Opcode.ADDK:
          case Opcode.SUBK:
          case Opcode.MULK:
          case Opcode.DIVK:
          case Opcode.MODK:
          case Opcode.POWK:
          case Opcode.ANDK:
          case Opcode.ORK:
            instruction.C = this.constants.indexOf(instruction.constantReference) + 1;
            break;

          case Opcode.GETIMPORT_2:
          case Opcode.GETIMPORT_3:
            for (let i = 0; i < instruction.constantImports.length; i++) {
              instruction.auxValues[i].value = this.constants.indexOf(instruction.constantImports[i]) + 1;
            }
            break;

          case Opcode.GETUPVAL:
          case Opcode.SETUPVAL:
            instruction.B += 1;
            break;

          case Opcode.JUMPXEQKN_0:
          case Opcode.JUMPXEQKN_1:
          case Opcode.JUMPXEQKS_0:
          case Opcode.JUMPXEQKS_1:
            instruction.auxValues[0].value = this.constants.indexOf(instruction.constantReference) + 1;
            instruction.D = prototype.instructions.indexOf(instruction.jumpReference) + 1;
            break;

          case Opcode.FORNLOOP_STATIC_MUTATED:
          case Opcode.FORNLOOP:
          case Opcode.FORNPREP:
          case Opcode.FORGLOOP:
          case Opcode.FORGLOOP_DEFAULT:
          case Opcode.FORGLOOP_GENERIC:
          case Opcode.FORGPREP_INEXT:
          case Opcode.FORGPREP_NEXT:
          case Opcode.FORGPREP:
          case Opcode.FORGPREP_END:
          case Opcode.JUMP:
          case Opcode.JUMPIF:
          case Opcode.JUMPIFNOT:
          case Opcode.JUMPIFEQ:
          case Opcode.JUMPIFLE:
          case Opcode.JUMPIFLT:
          case Opcode.JUMPIFNOTEQ:
          case Opcode.JUMPIFNOTLE:
          case Opcode.JUMPIFNOTLT:
          case Opcode.JUMPXEQKNIL_0:
          case Opcode.JUMPXEQKNIL_1:
          case Opcode.JUMPXEQKB_0_0:
          case Opcode.JUMPXEQKB_0_1:
          case Opcode.JUMPXEQKB_1_0:
          case Opcode.JUMPXEQKB_1_1:
          case Opcode.CFO_JUMP:
          case Opcode.CFO_OPAQUE_TRUE:
          case Opcode.CFO_OPAQUE_FALSE:
            instruction.D = prototype.instructions.indexOf(instruction.jumpReference) + 1;
            break;

          case Opcode.CFO_JUMP_XOR: {
            const target = prototype.instructions.indexOf(instruction.jumpReference) + 1;
            instruction.D = target ^ instruction.A;
            break;
          }

          case Opcode.CFO_DISPATCH:
            if (instruction.auxJumpReferences && instruction.auxValues) {
              for (let i = 0; i < instruction.auxJumpReferences.length && i < instruction.auxValues.length; i++) {
                instruction.auxValues[i].value = prototype.instructions.indexOf(instruction.auxJumpReferences[i]) + 1;
              }
            }
            break;
        }
      }
    }
  }
}
