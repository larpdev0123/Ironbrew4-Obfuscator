import { luaString } from '../ir/constants.js';
import { Instruction } from '../ir/instruction.js';
import { Opcode } from '../ir/opcodes.js';

const ILLEGAL_INSTRUCTIONS = new Set([
  Opcode.NOP,
  Opcode.RETURN,
  Opcode.RETURN_MULTRET,
  Opcode.POLYMORPHIC,
  Opcode.SUPEROP,
  Opcode.CUSTOM,
  Opcode.DECODESTRINGS,
  Opcode.CFO_JUMP,
  Opcode.CFO_JUMP_XOR,
  Opcode.CFO_OPAQUE_TRUE,
  Opcode.CFO_OPAQUE_FALSE,
  Opcode.CFO_STATE_SEED,
  Opcode.CFO_STATE_MIX,
  Opcode.CFO_DISPATCH,
]);

const FAKE_STRINGS = [
  'game', 'HttpGet', 'require', 'loadstring', 'assert', 'load', 'workspace',
  'tonumber', 'gmatch', 'gsub', 'string', 'tostring', 'pcall', 'error', 'setmetatable', 'getrawmetatable', 'getmetatable',
  'rawget', 'rawset', 'char', ' byte', 'len', 'assert', 'gBits8', 'gString', 'gSizet', 'gBits32', 'gBits64', 'gInt', 'Args',
  'Name', 'Vargs', 'Stack', 'Decode', 'syn', 'encrypt', 'decrypt', 'encode', 'OpargR', 'constants',
  'whitelisted', 'pairs', 'select', 'assert', 'pcall', 'typeof',
  'type', 'unpack', 'coroutine', 'table', 'rawget', 'rawset', 'new', '__instr__', '__const__', '__init__',
  'tostring', 'Chunk', 'sizeof', 'Key', '__concat', '__namecall', 'boomer',
];

function availableEnum(random, existing) {
  let value;
  do value = random.int(250); while (existing.has(value));
  existing.add(value);
  return value;
}

export function addFakeConstants(module) {
  for (const value of FAKE_STRINGS) module.constants.push(luaString(Buffer.from(value, 'latin1')));
}

export function encryptStrings(module, customVirtuals, existingEnums, random) {
  const key = random.range(1, 255);
  for (const constant of module.constants) {
    if (constant.kind !== 'String') continue;
    constant.value = Buffer.from(constant.value.map((byte) => byte ^ key));
  }

  const enumValue = availableEnum(random, existingEnums);
  const instruction = new Instruction(Opcode.DECODESTRINGS);
  instruction.A = key;
  instruction.enumOverride = enumValue;
  module.prototypes[module.entryPoint].instructions.unshift(instruction);
  customVirtuals.push({ kind: 'DECODESTRINGS', enum: enumValue, opcode: Opcode.DECODESTRINGS });
}

function isValidInstruction(instruction) {
  return instruction.jumpReference === null
    && !ILLEGAL_INSTRUCTIONS.has(instruction.opcode)
    && instruction.backReferences.length === 0
    && instruction.enumOverride === null
    && !instruction.mutated;
}

export function generatePolymorphics(module, customVirtuals, instructionVirtualMapping, existingEnums, random) {
  let total = 0;
  for (const prototype of module.prototypes) {
    let inPrototype = 0;
    if (total > 10) break;
    for (const instruction of prototype.instructions) {
      if (inPrototype > 3) break;
      if (!isValidInstruction(instruction) || random.int(101) <= 50) continue;

      const enumValue = availableEnum(random, existingEnums);
      instruction.virtualRef = instructionVirtualMapping.get(instruction.opcode);
      instruction.enumOverride = enumValue;
      instruction.mutated = true;
      customVirtuals.push({ kind: 'POLYMORPHIC', enum: enumValue, instruction });
      total++;
      inPrototype++;
    }
  }
}

export function generateSuperOperators(module, customVirtuals, instructionVirtualMapping, existingEnums, random) {
  let total = 0;
  const superOps = [];

  for (const prototype of module.prototypes) {
    if (total > 10) break;
    let instructions = [];
    let inPrototype = 0;

    for (const instruction of prototype.instructions) {
      if (inPrototype > 3) break;
      const valid = isValidInstruction(instruction);
      if (!valid && instructions.length < 6) {
        instructions = [];
        continue;
      }
      if (!valid || instructions.length > 10) {
        total++;
        inPrototype++;
        const enumValue = availableEnum(random, existingEnums);
        superOps.push({ kind: 'SUPEROP', enum: enumValue, instructions, rootPrototype: prototype });
        instructions = [];
        continue;
      }
      instructions.push(instruction);
    }
  }

  for (const virtual of superOps) {
    for (const instruction of virtual.instructions) {
      instruction.enumOverride = random.int(200);
      instruction.virtualRef = instructionVirtualMapping.get(instruction.opcode);
      instruction.mutated = true;
    }
    const instruction = new Instruction(Opcode.SUPEROP);
    instruction.enumOverride = virtual.enum;
    instruction.mutated = true;
    instruction.virtualRef = virtual;
    const index = virtual.rootPrototype.instructions.indexOf(virtual.instructions[0]);
    virtual.rootPrototype.instructions.splice(index, 0, instruction);
    customVirtuals.push(virtual);
  }
}
