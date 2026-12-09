import { BytecodeError, UnsupportedBytecodeError } from '../errors.js';
import {
  booleanConstant,
  closureRef,
  importRef,
  nilConstant,
  numberConstant,
  stringRef,
  tableConstant,
} from '../ir/constants.js';
import { AuxValue } from '../ir/instruction.js';
import { SoftInstruction, SoftModule, SoftPrototype } from './soft-ir.js';

const LUA_ENCODING = 'latin1';

class BinaryReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.offset = 0;
  }

  get remaining() {
    return this.bytes.length - this.offset;
  }

  need(length) {
    if (length < 0 || this.offset + length > this.bytes.length) {
      throw new BytecodeError(`Unexpected end of bytecode at offset ${this.offset} (need ${length} bytes)`);
    }
  }

  readByte() {
    this.need(1);
    return this.bytes[this.offset++];
  }

  readBoolean() {
    return this.readByte() !== 0;
  }

  readUInt32() {
    this.need(4);
    const value = this.bytes.readUInt32LE(this.offset);
    this.offset += 4;
    return value;
  }

  readInt32() {
    this.need(4);
    const value = this.bytes.readInt32LE(this.offset);
    this.offset += 4;
    return value;
  }

  readDouble() {
    this.need(8);
    const value = this.bytes.readDoubleLE(this.offset);
    this.offset += 8;
    return value;
  }

  readBytes(length) {
    this.need(length);
    const value = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }

  readVarUint() {
    let result = 0;
    let shift = 0;
    for (let count = 0; count < 5; count++) {
      const byte = this.readByte();
      result |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return result >>> 0;
      shift += 7;
    }
    throw new BytecodeError('Malformed variable-length integer in bytecode');
  }

  readString() {
    return Buffer.from(this.readBytes(this.readVarUint())).toString(LUA_ENCODING);
  }
}

export class Reader {
  constructor(input) {
    this.reader = input instanceof BinaryReader
      ? input
      : new BinaryReader(Buffer.from(input));
  }

  readList(reader) {
    const count = this.reader.readVarUint();
    const list = new Array(count);
    for (let i = 0; i < count; i++) list[i] = reader();
    return list;
  }

  readConstant() {
    const type = this.reader.readByte();
    switch (type) {
      case 0:
        return nilConstant();
      case 1:
        return booleanConstant(this.reader.readBoolean());
      case 2:
        return numberConstant(this.reader.readDouble());
      case 3:
        return stringRef(this.reader.readVarUint());
      case 4:
        return importRef(this.reader.readUInt32());
      case 5:
        return tableConstant(this.readList(() => this.reader.readVarUint()));
      case 6:
        return closureRef(this.reader.readVarUint());
      case 7:
        throw new BytecodeError('Vector constants are not supported by the Ironbrew4 bytecode reader');
      default:
        throw new BytecodeError(`Invalid Luau constant type: ${type}`);
    }
  }

  readPrototype(luauVersion, stringList) {
    const reader = this.reader;
    const prototype = new SoftPrototype();
    prototype.maxStackSize = reader.readByte();
    prototype.parameterCount = reader.readByte();
    prototype.upvalueCount = reader.readByte();
    prototype.isVararg = reader.readBoolean();

    if (luauVersion >= 4) {
      reader.readByte(); // flags
      const typeSize = reader.readVarUint();
      if (typeSize !== 0) {
        throw new BytecodeError('Typed Luau bytecode prototypes are not supported');
      }
    }

    const instructionCount = reader.readVarUint();
    const words = new Array(instructionCount);
    for (let i = 0; i < instructionCount; i++) words[i] = reader.readUInt32();

    for (let i = 0; i < instructionCount; i++) {
      const instruction = new SoftInstruction(words[i]);
      instruction.pc = i;
      // Luau jump operands are relative to the following instruction. The
      // original reader stores target-1 so a reference can be resolved by PC+D.
      prototype.instructionMapping.set(i - 1, instruction);
      prototype.instructions.push(instruction);
      if (!instruction.isExtended()) continue;
      i++;
      if (i >= instructionCount) throw new BytecodeError('Extended instruction is missing its AUX word');
      instruction.auxValues.push(new AuxValue(words[i]));
    }

    const constantCount = reader.readVarUint();
    for (let i = 0; i < constantCount; i++) prototype.constants.push(this.readConstant());

    const childCount = reader.readVarUint();
    for (let i = 0; i < childCount; i++) prototype.prototypeList.push(reader.readVarUint());

    prototype.lineDefined = reader.readVarUint();
    prototype.debugName = reader.readVarUint();
    prototype.name = prototype.debugName === 0 ? 'anonymous' : stringList[prototype.debugName - 1];

    if (reader.readBoolean()) {
      const lineGapLog2 = reader.readByte();
      const intervals = ((instructionCount - 1) >> lineGapLog2) + 1;
      reader.readBytes(instructionCount);
      for (let i = 0; i < intervals; i++) reader.readInt32();
    }

    prototype.debugInfo = { lineDefined: prototype.lineDefined, locals: [], upvalues: [] };
    if (reader.readBoolean()) {
      const localCount = reader.readVarUint();
      for (let i = 0; i < localCount; i++) {
        const name = stringRef(reader.readVarUint());
        const startPc = reader.readVarUint();
        const endPc = reader.readVarUint();
        reader.readByte();
        prototype.localList.push({ name, startPc, endPc });
        prototype.debugInfo.locals.push(prototype.localList.at(-1));
      }
      const upvalueCount = reader.readVarUint();
      for (let i = 0; i < upvalueCount; i++) {
        const name = stringRef(reader.readVarUint());
        prototype.upvalueList.push(name);
        prototype.debugInfo.upvalues.push(name);
      }
    }

    return prototype;
  }

  readModule() {
    const reader = this.reader;
    const luauVersion = reader.readByte();
    if (luauVersion === 0) {
      throw new BytecodeError('The provided bytecode is a compiler error message');
    }
    if (luauVersion < 3 || luauVersion > 6) {
      throw new UnsupportedBytecodeError(luauVersion);
    }

    let typesVersion = 0;
    if (luauVersion >= 4) typesVersion = reader.readByte();

    const module = new SoftModule();
    const stringCount = reader.readVarUint();
    for (let i = 0; i < stringCount; i++) module.strings.push(reader.readString());

    if (typesVersion === 3) {
      let index = reader.readByte();
      while (index !== 0) {
        reader.readVarUint();
        index = reader.readByte();
      }
    }

    const prototypeCount = reader.readVarUint();
    for (let i = 0; i < prototypeCount; i++) {
      module.prototypes.push(this.readPrototype(luauVersion, module.strings));
    }

    module.entryPoint = reader.readVarUint();
    if (module.entryPoint >= module.prototypes.length) {
      throw new BytecodeError(`Invalid entry point index: ${module.entryPoint}`);
    }
    return module;
  }
}

export function readModule(bytes) {
  return new Reader(bytes).readModule();
}
