import { createBinarySearchTree } from './binary-tree.js';
import { serialize } from './serializer.js';
import { VANILLA_VIRTUALS, virtualCode } from './virtuals.js';

const PRIORITY_PARTS = [
  ['typeof', 'type'],
  ['table_concat', 'table.concat'],
  ['mgetfenv', 'getfenv'],
  ['m_ENV', '_ENV'],
  ['to_string', 'tostring'],
  ['string_sub', 'string.sub'],
  ['string_char', 'string.char'],
  ['string_byte', 'string.byte'],
  ['string_len', 'string.len'],
  ['to_number', 'tonumber'],
  ['math_pi', 'math.pi'],
  ['math_floor', 'math.floor'],
  ['math_sin', 'math.sin'],
  ['math_cos', 'math.cos'],
  ['math_log', 'math.log'],
  ['math_abs', 'math.abs'],
  ['math_min', 'math.min'],
  ['math_max', 'math.max'],
  ['math_sqrt', 'math.sqrt'],
  ['math_ceil', 'math.ceil'],
  ['math_deg', 'math.deg'],
  ['math_rad', 'math.rad'],
  ['math_atan2', 'math.atan2'],
  ['math_pow', 'math.pow'],
  ['math_exp', 'math.exp'],
  ['math_fmod', 'math.fmod'],
  ['coro_create', 'coroutine.create'],
  ['string_unpack', 'string.unpack'],
  ['count', 'select'],
  ['string_gsub', 'string.gsub'],
  ['string_format', 'string.format'],
  ['coro_yield', 'coroutine.yield'],
  ['mpairs', 'pairs'],
  ['mipairs', 'ipairs'],
  ['exception', 'error'],
  ['table_unpack', 'table.unpack or unpack'],
  ['coro_resume', 'coroutine.resume'],
  ['protected_call', 'pcall'],
  ['bit_lib', 'bit32 or bit'],
  ['output', 'print'],
  ['ttisnumber', "function(v) return type(v) == 'number' end"],
  ['ttisfunction', "function(v) return type(v) == 'function' end"],
  ['_IB_CONDITION_RESULT_', 'print'],
  ['_IB_EMPTY_STRING_', "''"],
  ['_IB_ALWAYS_EMPTY_STRING_', "''"],
  ['_IB_ALWAYS_HASH_STRING_', "'#'"],
];

const TOP_PARTS = [
  ['table_move', `table.move or function(src, first, last, offset, dst)
  for i = 0, last - first do
    dst[offset + i] = src[first + i]
  end
end`],
  ['table_create', `table.create or function(n, value)
  local t = {}
  for i = 1, n do t[i] = value end
  return t
end`],
];

const LOWER_PARTS = [
  'local table_pack = table.pack or function(...) return {n = count("#", ...), ...} end',
  `local bitwise_lshift, bitwise_rshift, bitwise_and = nil, nil, nil
local xor_tab = (function()
  local t = {}
  for r = 0, 15 do
    t[r] = {}
    for c = 0, 15 do
      local a, b, x, p = r, c, 0, 1
      while a > 0 or b > 0 do
        if a % 2 ~= b % 2 then x = x + p end
        a, b, p = math_floor(a / 2), math_floor(b / 2), p * 2
      end
      t[r][c] = x
    end
  end
  return t
end)()`,
];

const BITWISE_PARTS = [
  ['and', `bitwise_and = bit_lib and bit_lib.band or function(a, b)
  local p, c = 1, 0
  while a > 0 and b > 0 do
    local ra, rb = a % 2, b % 2
    if ra + rb > 1 then c = c + p end
    a, b, p = (a - ra) / 2, (b - rb) / 2, p * 2
  end
  return c
end`],
  ['or', `local bitwise_or = bit_lib and bit_lib.bor or function(a, b)
  return 2 ^ 32 - 1 - bitwise_and(2 ^ 32 - a, 2 ^ 32 - b)
end`],
  ['xor', `local bitwise_xor = bit_lib and bit_lib.bxor or function(a, b)
  a = a % (2 ^ 32)
  b = b % (2 ^ 32)
  local res, c = 0, 1
  while a > 0 and b > 0 do
    local a2, b2 = a % 16, b % 16
    res = res + xor_tab[a2 + 1][b2 + 1] * c
    a = (a - a2) / 16
    b = (b - b2) / 16
    c = c * 16
  end
  res = res + a * c + b * c
  return res
end`],
  ['left', `bitwise_lshift = bit_lib and bit_lib.lshift or function(a, disp)
  if disp < 0 then return bitwise_rshift(a, -disp) end
  return (a * 2 ^ disp) % 2 ^ 32
end`],
  ['right', `bitwise_rshift = bit_lib and bit_lib.rshift or function(a, disp)
  if disp < 0 then return bitwise_lshift(a, -disp) end
  return math_floor(a % 2 ^ 32 / 2 ^ disp)
end`],
];

const READ_INTEGER = `local function read_integer()
  local value = string_unpack("i4", bytecode, position)
  position = position + 4
  return value
end`;
const READ_UNSIGNED = `local function read_unsigned_integer()
  local result = 0
  for i = 0, 7 do
    local value = read_byte()
    result = bitwise_or(result, bitwise_lshift(bitwise_and(value, 127), i * 7))
    if bitwise_and(value, 128) == 0 then break end
  end
  return result
end`;

const CONSTANT_BODIES = {
  nil: 'constants_table[i] = nil',
  true: 'constants_table[i] = true',
  false: 'constants_table[i] = false',
  number: `local value = string_unpack("d", bytecode, position)
position = position + 8
constants_table[i] = value`,
  string: `local size = read_unsigned_integer()
local value = ""
if size ~= 0 then
  value = string_unpack("c" .. size, bytecode, position)
  position = position + size
end
constants_table[i] = value`,
};

const REGISTER_READS = {
  A: 'instruction[1] = read_integer()',
  B: 'instruction[2] = read_integer()',
  C: 'instruction[3] = read_integer()',
  D: 'instruction[4] = read_integer()',
  ENUM: 'instruction[6] = read_integer()',
  AUX: `for i = 1, read_byte() do
  aux[i] = read_unsigned_integer()
end`,
  AUX2: 'instruction[7] = aux',
  INST: 'instructionsTable[i] = instruction',
};

function randomConstantTypes(random) {
  const values = new Set();
  const next = () => {
    let value;
    do value = random.range(1, 50); while (values.has(value));
    values.add(value);
    return value;
  };
  return { nil: next(), true: next(), false: next(), number: next(), string: next() };
}

function makeDeserializer(random, constantTypes) {
  const constantsFirst = random.bool();
  const registerOrder = random.shuffle(['A', 'B', 'C', 'D', 'ENUM', 'AUX', 'AUX2', 'INST']);
  const prototypeOrder = random.shuffle(['INSTRUCTIONS', 'BASIC_INFORMATION', 'INSERT']);
  const integerFirst = random.bool();
  const stringsFirst = random.bool();
  const instructionsFirst = random.bool();

  const declarations = random.shuffle([
    'local position = 1',
    'local constants_table = {}',
    'local prototype_list = {}',
  ]);
  const stringList = 'constants_table';
  const prototypeList = 'prototype_list';
  const moduleLists = stringsFirst
    ? `[1] = ${stringList},\n  [2] = ${prototypeList}`
    : `[2] = ${prototypeList},\n  [1] = ${stringList}`;

  const constantDeserializer = `local constantCount = read_unsigned_integer()
for i = 1, constantCount do
  local constantType = read_byte()
  ${createBinarySearchTree(Object.entries(constantTypes).map(([type, enumValue]) => ({
    enum: enumValue,
    code: CONSTANT_BODIES[type],
  })), 'constantType', random, 2)}
end`;

  const prototypeDeserializer = `local protoCount = read_unsigned_integer()
for i = 1, protoCount do
  local prototype = {
    [${instructionsFirst ? 1 : 2}] = {},
    [${instructionsFirst ? 2 : 1}] = {},
  }
  ${prototypeOrder.map((operation) => {
    if (operation === 'INSTRUCTIONS') return `local instructionsLength = read_unsigned_integer()
  prototype[1] = {}
  local instructionsTable = prototype[1]
  for i = 1, instructionsLength do
    local aux = {}
    local instruction = {}
    ${registerOrder.map((register) => REGISTER_READS[register]).join('\n    ')}
  end`;
    if (operation === 'BASIC_INFORMATION') return 'prototype[3] = read_byte()';
    return 'prototype_list[i] = prototype';
  }).join('\n  ')}
end`;

  return {
    constantsFirst,
    registerOrder,
    prototypeOrder,
    source: `${declarations.join('\n')}
local module = {
  ${moduleLists},
}
local function read_byte()
  local value = string_unpack(">B", bytecode, position)
  position = position + 1
  return value
end
${integerFirst ? READ_INTEGER : READ_UNSIGNED}
${integerFirst ? READ_UNSIGNED : READ_INTEGER}
${constantsFirst ? constantDeserializer : prototypeDeserializer}
${constantsFirst ? prototypeDeserializer : constantDeserializer}`,
  };
}

function makeWrapper(random, entryPoint, binaryTree) {
  const declarations = random.shuffle([
    'local top = -1',
    'local pc = 1',
    'local open_upvalues = {}',
    'local generalized_iterators = {}',
    'local constants = module[1]',
    'local instructions = proto[1]',
    'local env = mgetfenv and mgetfenv() or m_ENV',
    'local vstate = 0',
  ]);
  const registers = random.shuffle([
    'local OP_A = inst[1]',
    'local OP_B = inst[2]',
    'local OP_C = inst[3]',
    'local OP_D = inst[4]',
    'local enum = inst[6]',
    'local auxValues = inst[7]',
  ]);
  return `local function wrapClosure(module, proto, upvals)
  local function dispatch(stack, varargs)
    ${declarations.join('\n    ')}
    while true do
      local inst = instructions[pc]
      pc = pc + 1
      ${registers.join('\n      ')}
      ${binaryTree}
    end
  end
  local function wrapped(...)
    local passed = table_pack(...)
    local parameterCount = proto[3]
    local stack = {{}}
    local varargs = { [1] = 0, [2] = {} }
    table_move(passed, 1, parameterCount, 0, stack)
    if parameterCount < passed.n then
      varargs[1] = passed.n - parameterCount
      table_move(passed, parameterCount + 1, passed.n, 1, varargs[2])
    end
    local result = table_pack(protected_call(dispatch, stack, varargs))
    if result[1] then
      return table_unpack(result, 2, result.n)
    end
    exception("Ironbrew4 VM Error: \\n" .. result[2], 0)
  end
  return wrapped
end
return wrapClosure(module, module[2][${entryPoint + 1}], {})()`;
}

function allocateVirtualEnums(module, customVirtuals, random, deadVirtuals) {
  const existing = new Set(customVirtuals.map((virtual) => virtual.enum).filter((value) => value !== undefined));
  const vanilla = VANILLA_VIRTUALS.map((virtual) => ({ ...virtual }));
  const selected = [];
  const byOpcode = new Map();
  for (const virtual of vanilla) {
    if (!module.allOpcodes.has(virtual.opcode)) continue;
    let enumValue;
    do enumValue = random.int(Math.max(2, module.allOpcodes.size + existing.size)); while (existing.has(enumValue));
    existing.add(enumValue);
    virtual.enum = enumValue;
    selected.push(virtual);
    byOpcode.set(virtual.opcode, virtual);
  }

  for (const instruction of customVirtuals.flatMap((virtual) => virtual.instructions ?? [virtual.instruction].filter(Boolean))) {
    if (instruction.virtualRef) instruction.virtualRef = byOpcode.get(instruction.opcode);
  }
  selected.push(...customVirtuals);

  // Dead branches keep the same randomized binary-dispatch shape as the
  // original builder without introducing executable semantics.
  if (deadVirtuals) {
    const candidates = vanilla.filter((virtual) => !module.allOpcodes.has(virtual.opcode));
    const slots = Math.min(deadVirtuals, candidates.length);
    for (let i = 0; i < slots; i++) {
      let enumValue;
      do enumValue = random.int(Math.max(2, module.allOpcodes.size + existing.size + slots)); while (existing.has(enumValue));
      existing.add(enumValue);
      selected.push({ enum: enumValue, code: 'do end' });
    }
  }
  return { selected, byOpcode };
}

/** Build a standalone Luau script containing the serialized module and VM. */
export async function buildScript(module, options = {}) {
  const random = options.random;
  module.shuffle();
  module.prepareForLua();

  const customVirtuals = options.customVirtuals ?? [];
  const deadVirtuals = options.deadVirtuals ?? random.range(8, 26);
  const { selected, byOpcode } = allocateVirtualEnums(module, customVirtuals, random, deadVirtuals);
  const constantTypes = randomConstantTypes(random);
  const deserializer = makeDeserializer(random, constantTypes);
  const serialized = serialize(module, {
    constantsFirst: deserializer.constantsFirst,
    registerOrder: deserializer.registerOrder,
    prototypeOrder: deserializer.prototypeOrder,
    constantTypes,
    virtualsByOpcode: byOpcode,
  });

  const top = [...TOP_PARTS, ...PRIORITY_PARTS];
  random.shuffle(top);
  const declarations = top.map(([name, value]) => `local ${name} = ${value}`).join('\n');
  const lowerParts = [...LOWER_PARTS];
  random.shuffle(lowerParts);
  const bitwise = [...BITWISE_PARTS];
  random.shuffle(bitwise);
  const tree = createBinarySearchTree(
    selected.map((virtual) => ({ enum: virtual.enum, code: virtualCode(virtual) })),
    'enum',
    random,
    6,
  );

  return `${declarations}
${lowerParts.join('\n')}
if string_char and coro_create and string_unpack and to_number and string_gsub and math_floor and
   coro_yield and mpairs and mipairs and exception and typeof and table_unpack and coro_resume and protected_call then
else
  output("Your Lua version is missing functions required by Ironbrew4!")
end
${bitwise.map(([, code]) => code).join('\n')}
local bitwise_xor_string = function(key, str)
  local result = ""
  for i = 1, #str do
    result = result .. string_char(bitwise_xor(key, string_byte(str, i)))
  end
  return result
end
local character_set = {}
for code = 0, 255 do character_set[code] = string_char(code) end
local bytecode = string_gsub("${serialized}", "..", function(digits)
  return character_set[to_number(digits, 16)]
end)
${deserializer.source}
${makeWrapper(random, module.entryPoint, tree)}`;
}
