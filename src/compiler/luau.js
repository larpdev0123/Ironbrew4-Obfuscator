import { spawn } from 'node:child_process';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CompilationError } from '../errors.js';

export const DEFAULT_LUAU_COMPILE = 'luau-compile';
const BUNDLED_LUAU_COMPILE = fileURLToPath(
  new URL(`../../tools/luau/luau-compile${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url),
);

async function isExecutable(path) {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolveLuauCompile(explicit) {
  if (explicit) return explicit;
  for (const candidate of [process.env.LUAU_COMPILE, BUNDLED_LUAU_COMPILE, DEFAULT_LUAU_COMPILE]) {
    if (candidate && await isExecutable(candidate)) return candidate;
  }
  return DEFAULT_LUAU_COMPILE;
}

function runProcess(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const stdout = [];
    const stderr = [];
    let stdoutLength = 0;
    let settled = false;

    child.stdout.on('data', (chunk) => {
      stdoutLength += chunk.length;
      if (stdoutLength > 128 * 1024 * 1024) {
        if (!settled) {
          settled = true;
          child.kill();
          reject(new CompilationError('luau-compile output exceeded 128 MiB'));
        }
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on('data', (chunk) => stderr.push(chunk));

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      if (error.code === 'ENOENT') {
        reject(new CompilationError(
          `luau-compile was not found. Run tools/bootstrap-luau.sh, install Luau 0.685 on PATH, or set LUAU_COMPILE.`,
          { code: 'LUAU_COMPILE_NOT_FOUND', cause: error },
        ));
      } else {
        reject(new CompilationError(`Failed to start luau-compile: ${error.message}`, { cause: error }));
      }
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      const errorText = Buffer.concat(stderr).toString('utf8').trim();
      if (code !== 0) {
        reject(new CompilationError(
          `luau-compile failed${signal ? ` (${signal})` : ` with exit code ${code}`}${errorText ? `:\n${errorText}` : ''}`,
          { code: 'LUAU_COMPILE_FAILED', details: errorText },
        ));
        return;
      }
      resolve(Buffer.concat(stdout));
    });
  });
}

/**
 * Compile Luau source to binary bytecode using the same command line contract
 * as Ironbrew3: luau-compile --binary -g2 -O1 <file>.
 */
export async function compileLuau(source, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'ironbrew4-'));
  const sourcePath = join(directory, 'source.luau');
  try {
    await writeFile(sourcePath, source, 'utf8');
    const executable = await resolveLuauCompile(options.luauCompile);
    const bytecode = await runProcess(executable, ['--binary', '-g2', '-O1', sourcePath]);
    if (bytecode.length === 0) {
      throw new CompilationError('luau-compile returned empty bytecode');
    }
    return bytecode;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
