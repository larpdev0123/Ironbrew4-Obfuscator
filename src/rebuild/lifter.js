import { BytecodeError } from '../errors.js';
import { AuxValue } from '../ir/instruction.js';
import { Opcode } from '../ir/opcodes.js';
import { SoftInstruction } from '../bytecode/soft-ir.js';

function constantAt(prototype, index, context = 'constant') {
  const constant = prototype.constants[index];
  if (constant === undefined) {
    throw new BytecodeError(`Invalid ${context} index ${index} in prototype ${prototype.name}`);
  }
  return constant;
}

function jumpAt(prototype, instruction, offset) {
  const target = prototype.instructionMapping.get(instruction.pc + offset);
  if (!target) throw new BytecodeError(`Invalid jump target from instruction ${instruction.pc} in prototype ${prototype.name}`);
  return target;
}

export function buildReferences(module, prototype) {
  for (const instruction of prototype.instructions) {
    switch (instruction.opcode) {
      case Opcode.SETGLOBAL:
      case Opcode.GETTABLEKS:
      case Opcode.SETTABLEKS:
      case Opcode.NAMECALL:
      case Opcode.LOADKX:
      case Opcode.GETGLOBAL:
        instruction.constantReference = constantAt(prototype, instruction.auxValues[0].value);
        break;

      case Opcode.SUBRK:
      case Opcode.DIVRK:
        instruction.constantReference = constantAt(prototype, instruction.B);
        break;

      case Opcode.ADDK:
      case Opcode.SUBK:
      case Opcode.MULK:
      case Opcode.DIVK:
      case Opcode.MODK:
      case Opcode.POWK:
      case Opcode.ANDK:
      case Opcode.ORK:
        instruction.constantReference = constantAt(prototype, instruction.C);
        break;

      case Opcode.NEWCLOSURE:
        instruction.prototypeReference = module.prototypes[prototype.prototypeList[instruction.D]];
        break;

      case Opcode.NEWCLOSURENOUPS: {
        const reference = constantAt(prototype, instruction.D, 'closure');
        if (reference.kind !== 'ClosureRef') {
          throw new BytecodeError('NEWCLOSURENOUPS reference is not a ClosureRef');
        }
        instruction.prototypeReference = module.prototypes[reference.ref];
        break;
      }

      case Opcode.DUPTABLE:
      case Opcode.LOADK:
        instruction.constantReference = constantAt(prototype, instruction.D);
        break;

      case Opcode.GETIMPORT: {
        const aux = instruction.auxValues[0].value >>> 0;
        const count = aux >>> 30;
        const id0 = (aux >>> 20) & 0x3ff;
        instruction.constantImports = [constantAt(prototype, id0, 'import')];
        if (count >= 2) instruction.constantImports.push(constantAt(prototype, (aux >>> 10) & 0x3ff, 'import'));
        if (count >= 3) instruction.constantImports.push(constantAt(prototype, aux & 0x3ff, 'import'));
        break;
      }

      case Opcode.LOADB: {
        const target = jumpAt(prototype, instruction, instruction.C);
        instruction.jumpReference = target;
        target.backReferences.push(instruction);
        break;
      }

      case Opcode.JUMPXEQKN:
      case Opcode.JUMPXEQKS: {
        const aux = instruction.auxValues[0].value;
        instruction.constantReference = constantAt(prototype, aux & 0xffffff);
        const target = jumpAt(prototype, instruction, instruction.D);
        instruction.jumpReference = target;
        target.backReferences.push(instruction);
        break;
      }

      case Opcode.JUMP:
      case Opcode.JUMPBACK:
      case Opcode.JUMPIF:
      case Opcode.JUMPIFNOT:
      case Opcode.JUMPIFEQ:
      case Opcode.JUMPIFLE:
      case Opcode.JUMPIFLT:
      case Opcode.JUMPIFNOTEQ:
      case Opcode.JUMPIFNOTLE:
      case Opcode.JUMPIFNOTLT:
      case Opcode.FORGPREP_INEXT:
      case Opcode.FORGPREP_NEXT:
      case Opcode.FORGPREP:
      case Opcode.FORGLOOP:
      case Opcode.FORGLOOP_DEFAULT:
      case Opcode.FORNPREP:
      case Opcode.FORNLOOP:
      case Opcode.JUMPXEQKB:
      case Opcode.JUMPXEQKNIL: {
        const target = jumpAt(prototype, instruction, instruction.D);
        instruction.jumpReference = target;
        target.backReferences.push(instruction);
        break;
      }
    }
  }
}

export function removeJunkInstructions(_module, prototype) {
  for (const instruction of prototype.instructions) {
    switch (instruction.opcode) {
      case Opcode.PREPVARARGS:
        instruction.opcode = Opcode.JUMPTARGET;
        break;
      case Opcode.FASTCALL:
      case Opcode.FASTCALL1:
      case Opcode.FASTCALL2:
      case Opcode.FASTCALL2K:
      case Opcode.FASTCALL3:
        instruction.opcode = Opcode.NOP;
        break;
    }
  }
}

export function fixInvalidJumpReferences(_module, prototype) {
  for (let index = 0; index < prototype.instructions.length; index++) {
    const instruction = prototype.instructions[index];
    if (instruction.opcode === Opcode.JUMPTARGET) {
      prototype.instructions.splice(index, 1);
      index--;
      continue;
    }

    if (instruction.jumpReference?.opcode === Opcode.JUMPTARGET) {
      const reference = prototype.instructions[instruction.jumpReference.pc + 1];
      if (!reference) throw new BytecodeError('Unable to repair jump reference');
      instruction.jumpReference = reference;
      reference.backReferences.push(instruction);
    }
  }
}

export function rebuildReferenceInstructions(_module, prototype) {
  for (const instruction of prototype.instructions) {
    switch (instruction.opcode) {
      case Opcode.GETGLOBAL:
      case Opcode.SETGLOBAL:
      case Opcode.GETTABLEKS:
      case Opcode.SETTABLEKS:
      case Opcode.NAMECALL:
      case Opcode.LOADKX:
        instruction.auxValues = [new AuxValue(instruction.auxValues[0].value)];
        break;

      case Opcode.GETIMPORT: {
        const aux = instruction.auxValues[0].value >>> 0;
        const count = aux >>> 30;
        const id0 = (aux >>> 20) & 0x3ff;
        if (count >= 1 && count <= 3) {
          instruction.auxValues = [new AuxValue(count), new AuxValue(id0)];
          if (count >= 2) instruction.auxValues.push(new AuxValue((aux >>> 10) & 0x3ff));
          if (count >= 3) instruction.auxValues.push(new AuxValue(aux & 0x3ff));
        }
        break;
      }

      case Opcode.JUMPXEQKN:
      case Opcode.JUMPXEQKS: {
        const aux = instruction.auxValues[0].value;
        instruction.auxValues = [new AuxValue(aux & 0xffffff), new AuxValue(aux >>> 31)];
        break;
      }

      case Opcode.JUMPXEQKB: {
        const aux = instruction.auxValues[0].value;
        instruction.auxValues = [new AuxValue(aux & 1), new AuxValue(aux >>> 31)];
        break;
      }

      case Opcode.FORGLOOP:
        instruction.auxValues = [new AuxValue(instruction.auxValues[0].value & 0xf)];
        break;

      case Opcode.NEWCLOSURE:
        instruction.auxValues = [new AuxValue(instruction.prototypeReference.upvalueCount)];
        break;

      case Opcode.DUPTABLE:
        instruction.opcode = Opcode.NEWTABLE;
        if (!instruction.constantReference.removed) {
          instruction.constantReference.removed = true;
          const index = prototype.constants.indexOf(instruction.constantReference);
          if (index >= 0) prototype.constants.splice(index, 1);
        }
        instruction.B = 0;
        break;

      case Opcode.NEWCLOSURENOUPS:
        instruction.auxValues = [new AuxValue(instruction.prototypeReference.upvalueCount)];
        break;

      case Opcode.NEWTABLE:
        instruction.auxValues = null;
        break;
    }
  }
}

export function updateReferences(module, prototype) {
  for (const instruction of prototype.instructions) {
    switch (instruction.opcode) {
      case Opcode.GETGLOBAL:
      case Opcode.SETGLOBAL:
      case Opcode.GETTABLEKS:
      case Opcode.SETTABLEKS:
      case Opcode.NAMECALL:
      case Opcode.LOADKX:
        instruction.auxValues[0].value = prototype.constants.indexOf(instruction.constantReference) >>> 0;
        break;

      case Opcode.ADDK:
      case Opcode.SUBK:
      case Opcode.MULK:
      case Opcode.DIVK:
      case Opcode.MODK:
      case Opcode.POWK:
      case Opcode.ANDK:
      case Opcode.ORK:
        instruction.C = prototype.constants.indexOf(instruction.constantReference);
        break;

      case Opcode.NEWCLOSURENOUPS:
      case Opcode.NEWCLOSURE:
        instruction.D = module.prototypes.indexOf(instruction.prototypeReference);
        break;

      case Opcode.DUPTABLE:
        if (!instruction.constantReference.removed) {
          instruction.D = prototype.constants.indexOf(instruction.constantReference);
        }
        break;

      case Opcode.LOADK:
        instruction.D = prototype.constants.indexOf(instruction.constantReference);
        break;

      case Opcode.GETIMPORT: {
        const imports = instruction.constantImports;
        instruction.auxValues[1].value = prototype.constants.indexOf(imports[0]) >>> 0;
        if (instruction.auxValues[0].value >= 2) {
          instruction.auxValues[2].value = prototype.constants.indexOf(imports[1]) >>> 0;
        }
        if (instruction.auxValues[0].value >= 3) {
          instruction.auxValues[3].value = prototype.constants.indexOf(imports[2]) >>> 0;
        }
        break;
      }

      case Opcode.JUMPXEQKN:
      case Opcode.JUMPXEQKS:
        instruction.auxValues[0].value = prototype.constants.indexOf(instruction.constantReference) >>> 0;
        instruction.D = prototype.instructions.indexOf(instruction.jumpReference);
        break;

      case Opcode.JUMP:
      case Opcode.JUMPBACK:
      case Opcode.JUMPIF:
      case Opcode.JUMPIFNOT:
      case Opcode.FORGPREP_INEXT:
      case Opcode.FORGPREP_NEXT:
      case Opcode.FORGPREP:
      case Opcode.FORGLOOP:
      case Opcode.FORGLOOP_DEFAULT:
      case Opcode.FORNPREP:
      case Opcode.FORNLOOP:
      case Opcode.JUMPXEQKB:
      case Opcode.JUMPXEQKNIL:
        instruction.D = prototype.instructions.indexOf(instruction.jumpReference);
        break;
    }
  }
}

export function processInstructionsForRebuilding(_module, prototype) {
  for (let index = 0; index < prototype.instructions.length; index++) {
    const instruction = prototype.instructions[index];
    if (instruction.opcode === Opcode.FORGLOOP && !instruction.jumpReference?.preprocessForLoopForFunction) {
      prototype.instructions.splice(index, 0, new SoftInstruction());
      prototype.instructions.splice(index + 2, 0, new SoftInstruction());
      index += 2;
    }
  }
}

export function lift(module) {
  for (const prototype of module.prototypes) {
    buildReferences(module, prototype);
    removeJunkInstructions(module, prototype);
    fixInvalidJumpReferences(module, prototype);
    rebuildReferenceInstructions(module, prototype);
    updateReferences(module, prototype);
    processInstructionsForRebuilding(module, prototype);
    updateReferences(module, prototype);
  }
}
