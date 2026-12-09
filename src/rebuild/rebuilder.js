import { IronbrewError } from '../errors.js';
import { luaString } from '../ir/constants.js';
import { AuxValue, Instruction } from '../ir/instruction.js';
import { Module } from '../ir/module.js';
import { Opcode, opcodeName } from '../ir/opcodes.js';
import { Prototype } from '../ir/prototype.js';
import { lift } from './lifter.js';

function sourceString(module, reference) {
  const value = module.strings[reference - 1];
  if (value === undefined) throw new IronbrewError(`Invalid string reference ${reference}`);
  return value;
}

function emitConstant(module, original, sourceModule, emit) {
  switch (original.kind) {
    case 'Nil':
      return module.getConstant(original, emit);
    case 'Boolean':
    case 'Number':
      return module.getConstant(original, emit);
    case 'StringRef': {
      const value = sourceString(sourceModule, original.ref);
      const bytes = Buffer.from(value, 'latin1');
      return module.getConstant(luaString(bytes), emit);
    }
    case 'ImportRef': {
      // GETIMPORT is expanded before reaching this path. Keep a deterministic
      // fallback for standalone import constants.
      const value = sourceModule.strings[original.ref - 1]
        ?? sourceModule.strings[original.ref & 0x3ff]
        ?? '';
      return module.getConstant(luaString(Buffer.from(value, 'latin1')), emit);
    }
    case 'ClosureRef':
      return original.ref;
    default:
      throw new IronbrewError(`Invalid constant emitted: ${original.kind}`);
  }
}

function rebuildInstructions(sourceModule, sourcePrototype, module, prototype) {
  const emit = (constant) => {
    module.constants.push(constant);
    return module.constants.length - 1;
  };
  const getOrEmitConstant = (original) => emitConstant(module, original, sourceModule, emit);
  const instructions = prototype.instructions;
  instructions.push(...sourcePrototype.instructions.map(() => new Instruction()));

  const instructionMap = new Map();
  for (let i = 0; i < sourcePrototype.instructions.length; i++) {
    instructionMap.set(sourcePrototype.instructions[i], instructions[i]);
  }
  for (const source of sourcePrototype.instructions) {
    if (!source.jumpReference) continue;
    const target = instructionMap.get(source.jumpReference);
    if (!target) throw new IronbrewError('Jump reference points outside its prototype');
    const instruction = instructionMap.get(source);
    instruction.jumpReference = target;
    target.backReferences.push(instruction);
  }

  for (let index = 0; index < sourcePrototype.instructions.length; index++) {
    const source = sourcePrototype.instructions[index];
    const instruction = instructions[index];
    instruction.source = sourcePrototype;

    switch (source.opcode) {
      case Opcode.NOP:
        break;

      case Opcode.JUMPTARGET:
        instruction.opcode = Opcode.JUMPTARGET;
        instruction.writeOverride = 'A';
        instruction.A = 0;
        break;

      case Opcode.NEWTABLE:
      case Opcode.CLOSEUPVALS:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'A';
        instruction.A = source.A;
        break;

      case Opcode.MOVE:
      case Opcode.NOT:
      case Opcode.MINUS:
      case Opcode.LENGTH:
      case Opcode.GETUPVAL:
      case Opcode.SETUPVAL:
      case Opcode.GETVARARGS:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'AB';
        instruction.A = source.A;
        instruction.B = source.B;
        break;

      case Opcode.ADD:
      case Opcode.SUB:
      case Opcode.MUL:
      case Opcode.DIV:
      case Opcode.MOD:
      case Opcode.POW:
      case Opcode.AND:
      case Opcode.OR:
      case Opcode.GETTABLE:
      case Opcode.SETTABLE:
      case Opcode.SETTABLEN:
      case Opcode.GETTABLEN:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'ABC';
        instruction.A = source.A;
        instruction.B = source.B;
        instruction.C = source.C;
        if (source.opcode === Opcode.SETTABLEN || source.opcode === Opcode.GETTABLEN) instruction.C += 1;
        break;

      case Opcode.LOADN:
      case Opcode.LOADNIL:
      case Opcode.FORNPREP:
      case Opcode.FORNLOOP:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = source.D;
        break;

      case Opcode.NAMECALL:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'AB';
        instruction.A = source.A;
        instruction.B = source.B;
        instruction.auxValues = [new AuxValue(getOrEmitConstant(sourcePrototype.constants[source.auxValues[0].value]))];
        break;

      case Opcode.GETTABLEKS:
      case Opcode.SETTABLEKS:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'ABC';
        instruction.A = source.A;
        instruction.B = source.B;
        instruction.auxValues = [new AuxValue(getOrEmitConstant(sourcePrototype.constants[source.auxValues[0].value]))];
        break;

      case Opcode.SUBRK:
      case Opcode.DIVRK:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'ABC';
        instruction.A = source.A;
        instruction.B = getOrEmitConstant(sourcePrototype.constants[source.B]);
        instruction.C = source.C;
        break;

      case Opcode.ADDK:
      case Opcode.SUBK:
      case Opcode.MULK:
      case Opcode.DIVK:
      case Opcode.MODK:
      case Opcode.POWK:
      case Opcode.ANDK:
      case Opcode.ORK:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'ABC';
        instruction.A = source.A;
        instruction.B = source.B;
        instruction.C = getOrEmitConstant(sourcePrototype.constants[source.C]);
        break;

      case Opcode.GETGLOBAL:
      case Opcode.SETGLOBAL:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = getOrEmitConstant(sourcePrototype.constants[source.auxValues[0].value]);
        break;

      case Opcode.JUMP:
      case Opcode.JUMPBACK:
        instruction.opcode = Opcode.JUMP;
        instruction.writeOverride = 'D';
        instruction.D = source.D;
        break;

      case Opcode.JUMPIF:
      case Opcode.JUMPIFNOT:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = source.D;
        break;

      case Opcode.JUMPIFEQ:
      case Opcode.JUMPIFLE:
      case Opcode.JUMPIFLT:
      case Opcode.JUMPIFNOTEQ:
      case Opcode.JUMPIFNOTLE:
      case Opcode.JUMPIFNOTLT:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = source.D;
        instruction.auxValues = source.auxValues;
        break;

      case Opcode.JUMPXEQKNIL:
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = source.D;
        instruction.opcode = source.auxValues[0].value >>> 31 === 0
          ? Opcode.JUMPXEQKNIL_0
          : Opcode.JUMPXEQKNIL_1;
        break;

      case Opcode.JUMPXEQKB:
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = source.D;
        instruction.opcode = [
          Opcode.JUMPXEQKB_0_0,
          Opcode.JUMPXEQKB_0_1,
          Opcode.JUMPXEQKB_1_0,
          Opcode.JUMPXEQKB_1_1,
        ][source.auxValues[0].value | (source.auxValues[1].value << 1)] ?? instruction.opcode;
        break;

      case Opcode.JUMPXEQKN:
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = source.D;
        instruction.auxValues = [new AuxValue(getOrEmitConstant(sourcePrototype.constants[source.auxValues[0].value]))];
        instruction.opcode = source.auxValues[1].value === 0 ? Opcode.JUMPXEQKN_0 : Opcode.JUMPXEQKN_1;
        break;

      case Opcode.JUMPXEQKS:
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = source.D;
        instruction.auxValues = [new AuxValue(getOrEmitConstant(sourcePrototype.constants[source.auxValues[0].value]))];
        // Luau stores the JUMPXEQKS predicate bit inverted relative to the
        // numeric form; keep the virtual names aligned with their Lua bodies.
        instruction.opcode = source.auxValues[1].value === 0 ? Opcode.JUMPXEQKS_1 : Opcode.JUMPXEQKS_0;
        break;

      case Opcode.GETIMPORT:
        instruction.A = source.A;
        switch (source.auxValues[0].value) {
          case 1:
            instruction.opcode = Opcode.GETGLOBAL;
            instruction.writeOverride = 'AD';
            instruction.D = getOrEmitConstant(sourcePrototype.constants[source.auxValues[1].value]);
            break;
          case 2:
            instruction.opcode = Opcode.GETIMPORT_2;
            instruction.writeOverride = 'A';
            instruction.auxValues = [
              new AuxValue(getOrEmitConstant(sourcePrototype.constants[source.auxValues[1].value])),
              new AuxValue(getOrEmitConstant(sourcePrototype.constants[source.auxValues[2].value])),
            ];
            break;
          case 3:
            instruction.opcode = Opcode.GETIMPORT_3;
            instruction.writeOverride = 'A';
            instruction.auxValues = [
              new AuxValue(getOrEmitConstant(sourcePrototype.constants[source.auxValues[1].value])),
              new AuxValue(getOrEmitConstant(sourcePrototype.constants[source.auxValues[2].value])),
              new AuxValue(getOrEmitConstant(sourcePrototype.constants[source.auxValues[3].value])),
            ];
            break;
        }
        break;

      case Opcode.NEWCLOSURE:
        instruction.opcode = Opcode.NEWCLOSURE;
        instruction.writeOverride = 'AD';
        instruction.auxValues = source.auxValues;
        instruction.A = source.A;
        instruction.D = source.D;
        break;

      case Opcode.NEWCLOSURENOUPS:
        instruction.opcode = Opcode.NEWCLOSURENOUPS;
        instruction.writeOverride = 'AD';
        instruction.auxValues = source.auxValues;
        instruction.A = source.A;
        instruction.D = source.D;
        break;

      case Opcode.CALL:
        // Luau encodes LUA_MULTRET (-1) as 255 in the byte fields.
        if ((source.B === 0 || source.B === 255) && (source.C === 0 || source.C === 255)) {
          instruction.opcode = Opcode.CALL_MULTRET;
          instruction.writeOverride = 'A';
          instruction.A = source.A;
        } else if (source.B === 0 || source.B === 255) {
          instruction.opcode = Opcode.CALL_MULTPARAMS;
          instruction.writeOverride = 'AB';
          instruction.A = source.A;
          instruction.B = source.C === 255 ? 0 : source.C - 1;
        } else if (source.C === 0 || source.C === 255) {
          instruction.opcode = Opcode.CALL_MULTRETURN;
          instruction.writeOverride = 'AB';
          instruction.A = source.A;
          instruction.B = source.B;
        } else {
          instruction.opcode = Opcode.CALL;
          instruction.writeOverride = 'ABC';
          instruction.A = source.A;
          instruction.B = source.B - 1;
          instruction.C = source.C - 1;
        }
        break;

      case Opcode.RETURN:
        instruction.opcode = Opcode.RETURN;
        instruction.A = source.A;
        instruction.B = source.B;
        break;

      case Opcode.CONCAT:
        if (source.B === source.C - 1) {
          instruction.opcode = Opcode.CONCAT_SINGULAR;
          instruction.writeOverride = 'AB';
          instruction.A = source.A;
          instruction.B = source.B;
        } else {
          instruction.opcode = Opcode.CONCAT;
          instruction.writeOverride = 'ABC';
          instruction.A = source.A;
          instruction.B = source.B;
          instruction.C = source.C;
        }
        break;

      case Opcode.LOADKX:
        instruction.opcode = Opcode.LOADK;
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = getOrEmitConstant(sourcePrototype.constants[source.auxValues[0].value]);
        break;

      case Opcode.JUMPX:
        instruction.opcode = Opcode.JUMP;
        instruction.writeOverride = 'AD';
        instruction.A = 0;
        instruction.D = source.D;
        break;

      case Opcode.SETLIST:
        instruction.opcode = Opcode.SETLIST;
        instruction.writeOverride = 'ABC';
        instruction.A = source.A;
        instruction.B = source.B;
        instruction.C = source.C;
        instruction.auxValues = source.auxValues;
        break;

      case Opcode.FORGLOOP_DEFAULT:
        throw new IronbrewError('FORGLOOP_DEFAULT is not supported by the rebuilder');

      case Opcode.FORGLOOP:
        instruction.opcode = Opcode.FORGLOOP;
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = source.D;
        instruction.auxValues = source.auxValues;
        break;

      case Opcode.FORGPREP_FUNCTION:
      case Opcode.FORGPREP_INEXT:
      case Opcode.FORGPREP_NEXT:
      case Opcode.FORGPREP:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = source.D;
        break;

      case Opcode.LOADK:
        instruction.opcode = source.opcode;
        instruction.writeOverride = 'AD';
        instruction.A = source.A;
        instruction.D = getOrEmitConstant(sourcePrototype.constants[source.D]);
        break;

      case Opcode.LOADB:
        instruction.A = source.A;
        instruction.writeOverride = 'A';
        if (source.C === 0) {
          instruction.opcode = source.B === 1 ? Opcode.LOADB_TRUE : Opcode.LOADB_FALSE;
        } else if (source.C === 1) {
          instruction.opcode = source.B === 1 ? Opcode.JUMPLOADB_TRUE : Opcode.JUMPLOADB_FALSE;
        } else {
          throw new IronbrewError(`Invalid LOADB jump operand: ${source.C}`);
        }
        break;

      case Opcode.CAPTURE:
        instruction.opcode = Opcode.NOP;
        instruction.writeOverride = 'AB';
        instruction.A = source.A;
        instruction.B = source.B;
        break;

      default:
        throw new IronbrewError(`Encountered unsupported opcode in rebuilder: ${opcodeName(source.opcode)}`);
    }
  }

  for (const instruction of instructions) {
    module.allOpcodes.add(instruction.opcode);
    switch (instruction.opcode) {
      case Opcode.NEWCLOSURE:
      case Opcode.NEWCLOSURENOUPS:
        instruction.prototypeReference = module.prototypes[instruction.D];
        break;
      case Opcode.GETGLOBAL:
      case Opcode.SETGLOBAL:
      case Opcode.LOADK:
        instruction.constantReference = module.constants[instruction.D];
        break;
      case Opcode.GETTABLEKS:
      case Opcode.SETTABLEKS:
      case Opcode.NAMECALL:
        instruction.constantReference = module.constants[instruction.auxValues[0].value];
        break;
      case Opcode.SUBRK:
      case Opcode.DIVRK:
        instruction.constantReference = module.constants[instruction.B];
        break;
      case Opcode.ADDK:
      case Opcode.SUBK:
      case Opcode.MULK:
      case Opcode.DIVK:
      case Opcode.MODK:
      case Opcode.POWK:
      case Opcode.ANDK:
      case Opcode.ORK:
        instruction.constantReference = module.constants[instruction.C];
        break;
      case Opcode.GETIMPORT_2:
      case Opcode.GETIMPORT_3:
        instruction.constantImports = instruction.auxValues.map((value) => module.constants[value.value]);
        break;
      case Opcode.JUMPXEQKN_0:
      case Opcode.JUMPXEQKN_1:
      case Opcode.JUMPXEQKS_0:
      case Opcode.JUMPXEQKS_1:
        instruction.constantReference = module.constants[instruction.auxValues[0].value];
        break;
    }
  }
}

function rebuildModule(sourceModule, random) {
  const module = new Module(random);
  for (const sourcePrototype of sourceModule.prototypes) {
    const prototype = new Prototype(sourcePrototype.name);
    prototype.parameterCount = sourcePrototype.parameterCount;
    prototype.upvalueCount = sourcePrototype.upvalueCount;
    prototype.maxStackSize = sourcePrototype.maxStackSize;
    prototype.isVararg = sourcePrototype.isVararg;
    module.prototypes.push(prototype);
    rebuildInstructions(sourceModule, sourcePrototype, module, prototype);
  }
  module.entryPoint = sourceModule.entryPoint;
  for (const prototype of module.prototypes) {
    for (const instruction of prototype.instructions) {
      if (instruction.opcode === Opcode.NEWCLOSURE) {
        instruction.prototypeReference = module.prototypes[instruction.D];
      }
    }
  }
  return module;
}

export function rebuild(sourceModule, options = {}) {
  lift(sourceModule);
  return rebuildModule(sourceModule, options.random);
}
