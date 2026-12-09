import * as f from './factories.js';
import { rewrite } from './rewriters.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export function opaquePredicateRewriter(ast, random) {
  const protectedTables = new Set();
  function markProtected(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'Table' && node.fields.some((field) => field.value.type === 'Vararg')) {
      protectedTables.add(node);
      return;
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'type') continue;
      if (Array.isArray(value)) value.forEach(markProtected);
      else if (value && typeof value === 'object') markProtected(value);
    }
  }
  markProtected(ast);
  return rewrite(ast, (node) => {
    if (node.type === 'Table' && protectedTables.has(node)) return false;
    if (node.type === 'Literal' && node.kind === 'number' && Number(node.text) !== 0) {
      return generateOpaquePredicate(Number(node.text), random, 15);
    }
    return undefined;
  });
}

/** Predicate expressions ported from OpaquePredicateGenerator.cs. */
export function generateOpaquePredicate(targetValue, random, maxRandom = 4, fakeValue = -1) {
  const strategy = random.range(0, maxRandom);
  if (strategy === 0) return branchingPredicate(targetValue, fakeValue, random);
  if (strategy === 1) return directPredicate(targetValue, random);
  return f.number(targetValue);
}

function predicate(condition, target, fake) {
  return f.binary('or', f.binary('and', condition, target), fake);
}

function equal(left, right) { return f.binary('==', left, right); }
function length(value) { return f.unary('#', value); }

function branchingPredicate(targetValue, fakeValue, random) {
  if (Math.abs(fakeValue - (-1)) < 0.001) fakeValue = random.range(1000, 9999);
  const target = f.number(targetValue);
  const fake = f.number(fakeValue);
  const strategy = random.range(0, 16);
  switch (strategy) {
    case 0: {
      const n = random.range(2, 20);
      return predicate(equal(f.binary('^', f.unary('-', f.number(n)), f.number(2)), f.number(n * n)), target, fake);
    }
    case 1:
      return predicate(equal(f.binary('%', f.binary('*', target, f.number(2)), f.number(2)), f.number(0)), target, fake);
    case 2:
      return predicate(equal(f.call(f.identifier('math_abs'), [f.unary('-', target)]), target), target, fake);
    case 3:
      return predicate(equal(f.binary('+', target, f.number(0)), target), target, fake);
    case 4:
      return predicate(targetValue === 0 ? equal(f.number(0), f.number(0)) : equal(f.binary('/', target, target), f.number(1)), target, fake);
    case 5: {
      let text = '';
      const size = random.range(4, 10);
      for (let i = 0; i < size; i++) text += ALPHABET[random.range(0, ALPHABET.length)];
      return predicate(equal(length(f.string(text)), f.number(text.length)), target, fake);
    }
    case 6: {
      const ch = ALPHABET[random.range(0, ALPHABET.length)];
      return predicate(equal(f.call(f.identifier('string_sub'), [f.string(`${ch}xyz`), f.number(1), f.number(1)]), f.string(ch)), target, fake);
    }
    case 7: {
      const code = random.range(65, 90);
      return predicate(equal(f.call(f.identifier('string_byte'), [f.string(String.fromCharCode(code))]), f.number(code)), target, fake);
    }
    case 8: return predicate(equal(f.table(), f.number(0)), target, fake);
    case 9: return predicate(f.unary('not', f.unary('not', f.boolean(true))), target, fake);
    case 10: return targetValue === 0 ? target : predicate(equal(f.binary('or', target, f.boolean(false)), target), target, fake);
    case 11: return targetValue === 0 ? target : predicate(equal(f.binary('and', target, f.boolean(true)), target), fake, target);
    case 12: return predicate(equal(f.binary('*', target, f.number(1)), target), target, fake);
    case 13: return predicate(equal(f.binary('-', target, target), f.number(0)), target, fake);
    default: return target;
  }
}

function directPredicate(targetValue, random) {
  if (targetValue === 0) return f.number(targetValue);
  const target = f.number(targetValue);
  switch (random.range(0, 10)) {
    case 0: return f.binary('+', target, length(f.table()));
    case 1: return f.binary('/', f.binary('*', target, f.number(2)), f.number(2));
    case 2: return f.binary('-', f.binary('+', target, target), target);
    case 3: return f.binary('/', f.binary('^', target, f.number(2)), target);
    case 4: return f.binary('*', target, f.binary('-', f.number(2), f.number(1)));
    case 5: return f.binary('+', target, f.binary('-', length(f.string('a')), f.number(1)));
    case 6: return f.binary('+', target, f.binary('or', f.binary('and', f.boolean(true), f.number(0)), f.number(999)));
    case 7: {
      const key = f.table();
      return f.call(f.functionExpression([], f.block([
        f.localDecl(['k'], [key]),
        f.returnStatement([f.index(f.table([{ key: f.identifier('k'), value: target }]), f.identifier('k'))]),
      ])), []);
    }
    case 8: {
      const key = f.table();
      return f.call(f.functionExpression([], f.block([
        f.localDecl(['t'], [key]),
        f.assign([f.index(f.identifier('t'), f.identifier('t'))], [target]),
        f.returnStatement([f.index(f.identifier('t'), f.identifier('t'))]),
      ])), []);
    }
    default: return target;
  }
}
