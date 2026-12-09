import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { obfuscate, obfuscateOrThrow } from '../src/index.js';
import { preprocess } from '../src/preprocessor.js';
import { Random } from '../src/random.js';
import { findNativeTools } from './helpers/native.js';

const native = await findNativeTools();
const nativeTest = native ? test : test.skip;

function runProcess(file, args, timeout = 60000) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${file} timed out after ${timeout}ms`));
    }, timeout);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr) });
    });
  });
}

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'ironbrew4-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function compareWithNative(t, source, seed = 'integration', nativeSource = source) {
  const directory = await temporaryDirectory(t);
  const original = join(directory, 'original.lua');
  const obfuscated = join(directory, 'obfuscated.lua');
  await writeFile(original, nativeSource);
  const expected = await runProcess(native.runtime, [original]);
  assert.equal(expected.code, 0, expected.stderr.toString());

  const result = await obfuscate(source, {
    seed,
    luauCompile: native.compile,
    watermark: false,
    postProcess: true,
  });
  assert.equal(result.success, true, result.message);
  await writeFile(obfuscated, result.output);
  const actual = await runProcess(native.runtime, [obfuscated]);
  assert.equal(actual.code, 0, actual.stderr.toString());
  assert.deepEqual(actual.stdout, expected.stdout);
  return result;
}

nativeTest('obfuscates and executes a simple Luau script', { timeout: 60000 }, async (t) => {
  const result = await compareWithNative(t, 'print("hello")\n', 'hello');
  assert.match(result.output, /GET_STRING/);
  assert.match(result.output, /wrapClosure/);
  assert.ok(result.stats.instructions > 0);
  assert.ok(result.stats.bytes > 0);
});

nativeTest('all preprocessor macros preserve their values before and after obfuscation', { timeout: 60000 }, async (t) => {
  const source = `
print(IB_CIPHER_ROT13("Hello World"))
print(IB_ENCODING_BASE64("Ironbrew4"))
print(IB_HASH_MD5("abc"))
print(IB_HASH_SHA1("abc"))
print(IB_HASH_SHA256("abc"))
print(IB_HASH_SHA384("abc"))
print(IB_HASH_SHA512("abc"))
print(IB_ENCRYPT("macro string"))
print(IB_ENC_NUM(42))
print(IB_ENC_NUM(-12.5))
print(IB_ENC_NUM(0.125))
print(IB_ENC_NUM(((-42))))
print(IB_CIPHER_ROT13((("parenthesized"))))
`;
  const expected = `
print("Uryyb Jbeyq")
print("SXJvbmJyZXc0")
print("900150983CD24FB0D6963F7D28E17F72")
print("A9993E364706816ABA3E25717850C26C9CD0D89D")
print("BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD")
print("CB00753F45A35E8BB5A03D699AC65007272C32AB0EDED1631A8B605A43FF5BED8086072BA1E7CC2358BAECA134C825A7")
print("DDAF35A193617ABACC417349AE20413112E6FA4E89A97EA20A9EEEE64B55D39A2192992A274FC1A836BA3C23A3FEEBBD454D4423643CE80E2A9AC94FA54CA49F")
print("macro string")
print(42)
print(-12.5)
print(0.125)
print(-42)
print("cneragurfvmrq")
`;
  const directory = await temporaryDirectory(t);
  const preprocessed = join(directory, 'preprocessed.lua');
  const expectedFile = join(directory, 'expected.lua');
  await writeFile(preprocessed, preprocess(source, { random: new Random('macros') }));
  await writeFile(expectedFile, expected);
  const actualPreprocessed = await runProcess(native.runtime, [preprocessed]);
  const expectedRun = await runProcess(native.runtime, [expectedFile]);
  assert.equal(actualPreprocessed.code, 0, actualPreprocessed.stderr.toString());
  assert.equal(expectedRun.code, 0, expectedRun.stderr.toString());
  assert.deepEqual(actualPreprocessed.stdout, expectedRun.stdout);

  await compareWithNative(t, source, 'macros-full', expected);
});

nativeTest('encrypted numbers round-trip across sign, fraction, and range boundaries', { timeout: 60000 }, async (t) => {
  const values = [0, -0, 1, -1, 12.5, -12.5, 0.00000001, -0.00000001, 9999999.5, -9999999.5, 99999999, -99999999, 12345678, -12345678, 0.1, -0.1];
  const source = values.map((value, index) => `print(${index}, IB_ENC_NUM(${Object.is(value, -0) ? '-0' : value}))`).join('\n');
  const expected = values.map((value, index) => `print(${index}, ${Object.is(value, -0) ? '-0' : value})`).join('\n');
  const directory = await temporaryDirectory(t);
  const preprocessed = join(directory, 'preprocessed.lua');
  const expectedFile = join(directory, 'expected.lua');
  await writeFile(preprocessed, preprocess(source, { random: new Random('number-boundaries') }));
  await writeFile(expectedFile, expected);
  const actual = await runProcess(native.runtime, [preprocessed]);
  const expectedRun = await runProcess(native.runtime, [expectedFile]);
  assert.equal(actual.code, 0, actual.stderr.toString());
  assert.equal(expectedRun.code, 0, expectedRun.stderr.toString());
  assert.deepEqual(actual.stdout, expectedRun.stdout);
});

nativeTest('feature switches preserve execution semantics', { timeout: 60000 }, async (t) => {
  const source = 'local function f(...) return select("#", ...), ... end print(f(1, 2, 3))';
  const variants = [
    { polymorphics: false },
    { superOperators: false },
    { encryptStrings: false },
    { pushNumbers: false },
    { polymorphics: false, superOperators: false, encryptStrings: false, pushNumbers: false },
    { deadVirtuals: 0 },
  ];
  for (const [index, options] of variants.entries()) {
    await compareWithNative(t, source, `options-${index}`, source);
    // compareWithNative always disables the watermark; exercise the option
    // separately because it only changes the generated source prefix.
    const result = await obfuscate(source, { seed: `options-${index}`, luauCompile: native.compile, watermark: false, ...options });
    assert.equal(result.success, true, result.message);
  }
  const watermarked = await obfuscate(source, { seed: 'watermark', luauCompile: native.compile });
  assert.equal(watermarked.success, true, watermarked.message);
  assert.ok(watermarked.output.startsWith('--obfuscated with ironbrew4:tm:\n'));
});

nativeTest('the same seed is reproducible and a BOM is ignored', { timeout: 60000 }, async () => {
  const options = { seed: 'deterministic', luauCompile: native.compile, watermark: false };
  const first = await obfuscate('print("deterministic")', options);
  const second = await obfuscate('\uFEFFprint("deterministic")', options);
  const different = await obfuscate('print("deterministic")', { ...options, seed: 'different' });
  assert.equal(first.success, true, first.message);
  assert.equal(second.success, true, second.message);
  assert.equal(different.success, true, different.message);
  assert.equal(first.output, second.output);
  assert.notEqual(first.output, different.output);
});

test('public API reports failures without throwing from obfuscate', async () => {
  const invalid = await obfuscate('local =');
  assert.equal(invalid.success, false);
  assert.equal(invalid.output, null);
  assert.equal(typeof invalid.message, 'string');
  await assert.rejects(() => obfuscateOrThrow('local ='));
  const unsupported = await obfuscate('print(1)', { version: 'fivem' });
  assert.equal(unsupported.success, false);
  assert.match(unsupported.message, /Unsupported Ironbrew version/);
});

test('CLI reports the Ironbrew4 version', async () => {
  const result = await runProcess(process.execPath, ['bin/ironbrew4.js', '--version']);
  assert.equal(result.code, 0, result.stderr.toString());
  assert.equal(result.stdout.toString(), 'ironbrew4 0.1.0\n');
});

const validationRoot = new URL('../ironbrew3-main/src/Ironbrew3.Validation/Tests/', import.meta.url);
for (const suite of ['Staging', 'Conformance']) {
  const files = (await readdir(new URL(`${suite}/`, validationRoot)))
    .filter((file) => file.endsWith('.lua'))
    .sort();
  for (const file of files) {
    nativeTest(`validation ${suite}/${file}`, { timeout: 90000 }, async (t) => {
      const source = (await readFile(new URL(`${suite}/${file}`, validationRoot), 'utf8')).replace(/^\uFEFF/, '');
      const directory = await temporaryDirectory(t);
      const original = join(directory, 'original.lua');
      await writeFile(original, source);
      const expected = await runProcess(native.runtime, [original]);
      if (expected.code !== 0) {
        t.skip(`native reference fixture exits ${expected.code}: ${expected.stderr.toString().split('\n')[0]}`);
        return;
      }
      await compareWithNative(t, source, `validation:${suite}:${file}`);
    });
  }
}
