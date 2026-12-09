import { createHash, randomBytes } from 'node:crypto';

export const SYSTEM_RANDOM = Symbol('ironbrew4.system-random');

function normalizeSeed(seed) {
  if (seed === undefined || seed === SYSTEM_RANDOM) return randomBytes(32);
  if (typeof seed === 'string') return createHash('sha256').update(seed).digest();
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return createHash('sha256').update(String(seed)).digest();
  }
  if (seed instanceof Uint8Array) {
    const bytes = Buffer.from(seed);
    return bytes.length >= 32 ? bytes.subarray(0, 32) : createHash('sha256').update(bytes).digest();
  }
  throw new TypeError('Random seed must be a string, number, Uint8Array, or undefined');
}

function rotateLeft(value, bits) {
  return ((value << bits) | (value >>> (32 - bits))) >>> 0;
}

/** Small deterministic PRNG (xoshiro128**) with a crypto-random default seed. */
export class Random {
  constructor(seed = SYSTEM_RANDOM) {
    const bytes = normalizeSeed(seed);
    this.state = new Uint32Array(4);
    for (let i = 0; i < 4; i++) {
      this.state[i] = bytes.readUInt32LE(i * 4);
    }
    if ((this.state[0] | this.state[1] | this.state[2] | this.state[3]) === 0) {
      this.state[0] = 0x9e3779b9;
    }
  }

  nextUint32() {
    const [s0, s1, s2, s3] = this.state;
    const result = Math.imul(rotateLeft(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (s1 << 9) >>> 0;
    let next2 = s2 ^ s0;
    let next3 = s3 ^ s1;
    let next1 = s1 ^ next2;
    let next0 = s0 ^ next3;
    next2 ^= t;
    next3 = rotateLeft(next3, 19);
    this.state[0] = next0;
    this.state[1] = next1;
    this.state[2] = next2;
    this.state[3] = next3;
    return result;
  }

  /** Unsigned integer in [0, max). */
  int(max) {
    if (!Number.isSafeInteger(max) || max <= 0) {
      throw new RangeError('Random upper bound must be a positive safe integer');
    }
    if (max === 1) return 0;
    if (max <= 0x100000000) return this.nextUint32() % max;
    // Combine 53 bits so the intermediate remains an exact safe integer.
    const value = this.nextUint32() + (this.nextUint32() & 0x1fffff) * 0x100000000;
    return value % max;
  }

  /** Integer in [min, max). */
  range(min, max) {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || max <= min) {
      throw new RangeError('Invalid random integer range');
    }
    return min + this.int(max - min);
  }

  bool(chance = 0.5) {
    return this.nextUint32() / 0x100000000 < chance;
  }

  pick(items) {
    return items[this.int(items.length)];
  }

  shuffle(items) {
    for (let i = 0; i < items.length; i++) {
      const j = this.range(i, items.length);
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  bytes(length) {
    const output = new Uint8Array(length);
    for (let i = 0; i < length; i++) output[i] = this.nextUint32() & 0xff;
    return output;
  }
}

export function createRandom(options = {}) {
  return new Random(options.seed);
}
