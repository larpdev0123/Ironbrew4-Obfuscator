import { readFile, writeFile } from 'node:fs/promises';
import { compileLuau } from './compiler/luau.js';
import { readModule } from './bytecode/reader.js';
import { rebuild } from './rebuild/rebuilder.js';
import { createRandom } from './random.js';
import { preprocess } from './preprocessor.js';
import { stringRef } from './ir/constants.js';
import {
  addFakeConstants,
  encryptStrings,
  generatePolymorphics,
  generateSuperOperators,
} from './obfuscate/transforms.js';
import { buildScript } from './vm/script-builder.js';
import { VANILLA_VIRTUALS } from './vm/virtuals.js';
import { wrapLiterals } from './vm/literal-wrapper.js';
import { minifyLua } from './vm/lua-lexer.js';

export const VERSION = '0.1.0';
export const WATERMARK = '--obfuscated with ironbrew4:tm:\n';

function injectId(softModule, id) {
  const value = Buffer.from(`ID: ${String(id)}`, 'latin1').map((byte) => byte ^ 69);
  softModule.strings.push(value.toString('latin1'));
  softModule.prototypes[softModule.entryPoint].constants.push(stringRef(softModule.strings.length - 1));
}

/**
 * Obfuscate Luau source using the Ironbrew4 JavaScript engine.
 * Resolves with { success, output, message, stats } and never throws for
 * compilation/obfuscation failures.
 */
export async function obfuscate(input, options = {}) {
  try {
    if (typeof input !== 'string') throw new TypeError('Luau source must be a string');
    if ((options.version ?? 'free') !== 'free') throw new Error(`Unsupported Ironbrew version: ${options.version}`);

    const random = options.random ?? createRandom(options);
    const source = input.replace(/^\uFEFF/, '');
    const processed = preprocess(source, { random });
    const bytecode = await compileLuau(processed, { luauCompile: options.luauCompile });
    const softModule = readModule(bytecode);
    injectId(softModule, options.id ?? 0);

    const module = rebuild(softModule, { random });
    const instructionVirtualMapping = new Map(VANILLA_VIRTUALS.map((virtual) => [virtual.opcode, virtual]));
    const customVirtuals = [];
    const existingEnums = new Set();

    if (options.polymorphics !== false) {
      generatePolymorphics(module, customVirtuals, instructionVirtualMapping, existingEnums, random);
    }
    if (options.superOperators !== false) {
      generateSuperOperators(module, customVirtuals, instructionVirtualMapping, existingEnums, random);
    }
    addFakeConstants(module);
    if (options.encryptStrings !== false) {
      encryptStrings(module, customVirtuals, existingEnums, random);
    }

    let output = await buildScript(module, {
      random,
      customVirtuals,
      watermark: false,
    });
    output = wrapLiterals(output, random, { pushNumbers: options.pushNumbers !== false });
    if (!options.pretty) output = minifyLua(output);
    if (options.watermark !== false) output = WATERMARK + output;

    return {
      success: true,
      output,
      message: '',
      stats: {
        constants: module.constants.length,
        prototypes: module.prototypes.length,
        instructions: module.prototypes.reduce((total, prototype) => total + prototype.instructions.length, 0),
        customVirtuals: customVirtuals.length,
        bytes: Buffer.byteLength(output),
      },
    };
  } catch (error) {
    return {
      success: false,
      output: null,
      message: error instanceof Error ? error.message : String(error),
      error,
    };
  }
}

export async function obfuscateOrThrow(input, options = {}) {
  const result = await obfuscate(input, options);
  if (!result.success) throw result.error instanceof Error ? result.error : new Error(result.message);
  return result.output;
}

export async function obfuscateFile(inputPath, outputPath, options = {}) {
  try {
    const source = await readFile(inputPath, 'utf8');
    const result = await obfuscate(source, options);
    if (!result.success) return result;
    await writeFile(outputPath, result.output, 'utf8');
    return { ...result, inputPath, outputPath };
  } catch (error) {
    return {
      success: false,
      output: null,
      message: error instanceof Error ? error.message : String(error),
      error,
    };
  }
}

export { compileLuau } from './compiler/luau.js';
export { readModule } from './bytecode/reader.js';
export { Opcode, opcodeName } from './ir/opcodes.js';
export { Random } from './random.js';
export { IronbrewError, BytecodeError, CompilationError, UnsupportedBytecodeError } from './errors.js';
