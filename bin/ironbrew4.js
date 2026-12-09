#!/usr/bin/env node

import { resolve } from 'node:path';
import { IronbrewError, obfuscateFile } from '../src/index.js';

const VERSION = '0.1.0';

function usage() {
  return `Ironbrew4 ${VERSION}
Luau obfuscator (JavaScript engine)

Usage:
  ironbrew4 <inputFile> <outputFile> [options]
  ironbrew4 --help

Options:
  --luau-compile <path>  Path to luau-compile (default: LUAU_COMPILE or PATH)
  --seed <value>         Deterministic random seed
  --no-watermark         Omit the Ironbrew4 watermark
  --pretty               Keep readable formatting
  --version              Print version
`;
}

function parseArgs(argv) {
  const options = {
    luauCompile: process.env.LUAU_COMPILE,
    seed: undefined,
    watermark: true,
    pretty: false,
  };

  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--version':
      case '-v':
        options.version = true;
        break;
      case '--luau-compile':
        if (!argv[i + 1]) throw new IronbrewError('--luau-compile requires a path');
        options.luauCompile = argv[++i];
        break;
      case '--seed':
        if (!argv[i + 1]) throw new IronbrewError('--seed requires a value');
        options.seed = argv[++i];
        break;
      case '--no-watermark':
        options.watermark = false;
        break;
      case '--pretty':
        options.pretty = true;
        break;
      default:
        if (arg.startsWith('-')) throw new IronbrewError(`Unknown option: ${arg}`);
        positional.push(arg);
    }
  }

  return { options, positional };
}

async function main() {
  const { options, positional } = parseArgs(process.argv.slice(2));

  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  if (options.version) {
    process.stdout.write(`ironbrew4 ${VERSION}\n`);
    return;
  }

  if (positional.length === 0) {
    positional.push('tests/input.lua', 'obfuscated.lua');
  }
  if (positional.length !== 2) {
    throw new IronbrewError('Invalid arguments, expected <inputFile> <outputFile>');
  }

  const inputPath = resolve(positional[0]);
  const outputPath = resolve(positional[1]);
  const result = await obfuscateFile(inputPath, outputPath, options);

  if (!result.success) {
    throw new IronbrewError(result.message);
  }

  process.stdout.write(`Saved to ${outputPath}\n`);
}

main().catch((error) => {
  process.stderr.write(`ironbrew4: ${error.message}\n`);
  process.exitCode = 1;
});
