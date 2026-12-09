import { access, constants } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

async function executable(path) {
  if (!path) return false;
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function findNativeTools() {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const compileCandidates = [
    process.env.LUAU_COMPILE,
    `${root}tools/luau/luau-compile${suffix}`,
    'luau-compile',
  ].filter(Boolean);
  for (const candidate of compileCandidates) {
    if (await executable(candidate)) {
      const runtimeCandidates = [
        process.env.LUAU,
        `${root}tools/luau/luau${suffix}`,
        'luau',
      ].filter(Boolean);
      for (const runtime of runtimeCandidates) {
        if (await executable(runtime)) return { compile: candidate, runtime };
      }
    }
  }
  return null;
}
