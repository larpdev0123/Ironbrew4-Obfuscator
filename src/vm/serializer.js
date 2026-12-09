import { ConstantType } from '../ir/constants.js';

function writeInt32(chunks, value) {
  const buffer = Buffer.allocUnsafe(4);
  buffer.writeInt32LE(Number(value) | 0, 0);
  chunks.push(buffer);
}

function writeDouble(chunks, value) {
  const buffer = Buffer.allocUnsafe(8);
  buffer.writeDoubleLE(Number(value), 0);
  chunks.push(buffer);
}

function writeVarUint(chunks, value) {
  let remaining = Number(value) >>> 0;
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining !== 0) byte |= 0x80;
    chunks.push(Buffer.from([byte]));
  } while (remaining !== 0);
}

function writeConstants(chunks, module, constantTypes) {
  writeVarUint(chunks, module.constants.length);
  for (const constant of module.constants) {
    let type;
    switch (constant.kind) {
      case ConstantType.NIL: type = constantTypes.nil; break;
      case ConstantType.BOOLEAN: type = constant.value ? constantTypes.true : constantTypes.false; break;
      case ConstantType.NUMBER:
        type = constantTypes.number;
        chunks.push(Buffer.from([type]));
        writeDouble(chunks, constant.value);
        continue;
      case ConstantType.STRING:
        type = constantTypes.string;
        chunks.push(Buffer.from([type]));
        writeVarUint(chunks, constant.value.length);
        chunks.push(Buffer.from(constant.value));
        continue;
      default:
        throw new Error(`Unsupported serialized constant: ${constant.kind}`);
    }
    chunks.push(Buffer.from([type]));
  }
}

function writeInstruction(chunks, instruction, registerOrder, virtualsByOpcode) {
  for (const register of registerOrder) {
    switch (register) {
      case 'A': writeInt32(chunks, instruction.A); break;
      case 'B': writeInt32(chunks, instruction.B); break;
      case 'C': writeInt32(chunks, instruction.C); break;
      case 'D': writeInt32(chunks, instruction.D); break;
      case 'ENUM': {
        const virtual = virtualsByOpcode.get(instruction.opcode);
        const enumValue = instruction.enumOverride ?? virtual?.enum;
        if (enumValue === undefined) {
          throw new Error(`No instruction enum assigned for opcode ${instruction.opcode}`);
        }
        writeInt32(chunks, enumValue);
        break;
      }
      case 'AUX': {
        const values = instruction.auxValues ?? [];
        if (values.length > 255) throw new Error('An instruction cannot contain more than 255 auxiliary values');
        chunks.push(Buffer.from([values.length]));
        for (const value of values) writeVarUint(chunks, value.value);
        break;
      }
      case 'AUX2':
      case 'INST':
        break;
      default:
        throw new Error(`Unsupported serialized register: ${register}`);
    }
  }
}

function writePrototypes(chunks, module, prototypeOrder, registerOrder, virtualsByOpcode) {
  writeVarUint(chunks, module.prototypes.length);
  for (const prototype of module.prototypes) {
    for (const operation of prototypeOrder) {
      switch (operation) {
        case 'INSTRUCTIONS':
          writeVarUint(chunks, prototype.instructions.length);
          for (const instruction of prototype.instructions) {
            writeInstruction(chunks, instruction, registerOrder, virtualsByOpcode);
          }
          break;
        case 'BASIC_INFORMATION':
          chunks.push(Buffer.from([prototype.parameterCount & 0xff]));
          break;
        case 'INSERT':
          break;
        default:
          throw new Error(`Unsupported prototype deserializer: ${operation}`);
      }
    }
  }
}

/**
 * Serialize the rebuilt IR using Ironbrew3's free-VM wire format. The reader
 * and this writer intentionally share randomized register/prototype ordering.
 */
export function serialize(module, options = {}) {
  const chunks = [];
  const registerOrder = options.registerOrder ?? ['A', 'B', 'C', 'D', 'ENUM', 'AUX', 'AUX2', 'INST'];
  const prototypeOrder = options.prototypeOrder ?? ['INSTRUCTIONS', 'BASIC_INFORMATION', 'INSERT'];
  const constantsFirst = options.constantsFirst ?? true;
  const constantTypes = options.constantTypes ?? { nil: 1, true: 2, false: 3, number: 4, string: 5 };
  const virtualsByOpcode = options.virtualsByOpcode ?? new Map();

  if (constantsFirst) {
    writeConstants(chunks, module, constantTypes);
    writePrototypes(chunks, module, prototypeOrder, registerOrder, virtualsByOpcode);
  } else {
    writePrototypes(chunks, module, prototypeOrder, registerOrder, virtualsByOpcode);
    writeConstants(chunks, module, constantTypes);
  }
  return Buffer.concat(chunks).toString('hex').toUpperCase();
}
