import { Opcode } from '../ir/opcodes.js';

const v = (opcode, code = '') => ({ opcode: Opcode[opcode], code });

const genericIteratorArguments = Array.from({ length: 190 }, (_, i) => `r${i + 1}`).join(', ');
const genericIteratorResults = `{${genericIteratorArguments}}`;

// The Lua bodies intentionally keep the original register-oriented VM model.
// OP_A..OP_D, enum and auxValues are loaded by the interpreter before dispatch.
export const VANILLA_VIRTUALS = [
  v('NOP'),
  v('JUMPTARGET'),
  v('LOADK', 'stack[OP_A] = constants[OP_D]'),
  v('LOADB', 'stack[OP_A] = OP_B == 1\npc = pc + OP_C'),
  v('LOADB_TRUE', 'stack[OP_A] = true'),
  v('LOADB_FALSE', 'stack[OP_A] = false'),
  v('JUMPLOADB', 'stack[OP_A] = OP_B == 1\npc = pc + 1'),
  v('JUMPLOADB_TRUE', 'stack[OP_A] = true\npc = pc + 1'),
  v('JUMPLOADB_FALSE', 'stack[OP_A] = false\npc = pc + 1'),
  v('LOADN', 'stack[OP_A] = OP_D'),
  v('LOADN_RANGE', 'for i = OP_A, OP_D do\n  stack[i] = auxValues[1]\nend'),
  v('LOADNIL', 'stack[OP_A] = nil'),
  v('LOADNIL_RANGE', 'for i = OP_A, OP_B do\n  stack[i] = nil\nend'),
  v('MOVE', 'stack[OP_A] = stack[OP_B]'),
  v('MOVE_MULTI', 'stack[OP_A] = stack[OP_B]'),
  v('GETGLOBAL', 'stack[OP_A] = env[constants[OP_D]]'),
  v('SETGLOBAL', 'env[constants[OP_D]] = stack[OP_A]'),
  v('GETUPVAL', 'local uv = upvals[OP_B]\nstack[OP_A] = uv[1][uv[2]]'),
  v('SETUPVAL', 'local uv = upvals[OP_B]\nuv[1][uv[2]] = stack[OP_A]'),
  v('CLOSEUPVALS', `for i, uv in mpairs(open_upvalues) do
  if uv[2] >= OP_A then
    uv[3] = uv[1][uv[2]]
    uv[1] = uv
    uv[2] = 3
    open_upvalues[i] = nil
  end
end`),
  v('GETIMPORT_1', 'stack[OP_A] = env[constants[auxValues[1]]]'),
  v('GETIMPORT_2', 'stack[OP_A] = env[constants[auxValues[1]]][constants[auxValues[2]]]'),
  v('GETIMPORT_3', 'stack[OP_A] = env[constants[auxValues[1]]][constants[auxValues[2]]][constants[auxValues[3]]]'),
  v('NEWTABLE', 'stack[OP_A] = {}'),
  v('GETTABLE', 'stack[OP_A] = stack[OP_B][stack[OP_C]]'),
  v('GETTABLEKS', 'stack[OP_A] = stack[OP_B][constants[auxValues[1]]]'),
  v('GETTABLEN', 'stack[OP_A] = stack[OP_B][OP_C]'),
  v('SETTABLE', 'stack[OP_B][stack[OP_C]] = stack[OP_A]'),
  v('SETTABLEKS', 'stack[OP_B][constants[auxValues[1]]] = stack[OP_A]'),
  v('SETTABLEN', 'stack[OP_B][OP_C] = stack[OP_A]'),
  v('NAMECALL', 'stack[OP_A + 1] = stack[OP_B]\nstack[OP_A] = stack[OP_B][constants[auxValues[1]]]'),
  v('NEWCLOSURE', `local newPrototype = module[2][OP_D]
local upvalues = {}
stack[OP_A] = wrapClosure(module, newPrototype, upvalues)
for i = 1, auxValues[1] do
  local pseudo = instructions[pc]
  local upvalueType = pseudo[1]
  pc = pc + 1
  if upvalueType == 0 then
    local upvalue = { [3] = stack[pseudo[2]], [2] = 3 }
    upvalue[1] = upvalue
    upvalues[i] = upvalue
  elseif upvalueType == 1 then
    local index = pseudo[2]
    local previous = open_upvalues[index]
    if previous == nil then
      previous = { [2] = index, [1] = stack }
      open_upvalues[index] = previous
    end
    upvalues[i] = previous
  elseif upvalueType == 2 then
    upvalues[i] = upvals[pseudo[2] + 1]
  end
end`),
  v('NEWCLOSURENOUPS', `local newPrototype = module[2][OP_D]
local upvalues = {}
stack[OP_A] = wrapClosure(module, newPrototype, upvalues)
for i = 1, auxValues[1] do
  local pseudo = instructions[pc]
  local upvalueType = pseudo[1]
  pc = pc + 1
  if upvalueType == 0 then
    local upvalue = { [3] = stack[pseudo[2]], [2] = 3 }
    upvalue[1] = upvalue
    upvalues[i] = upvalue
  elseif upvalueType == 1 then
    local index = pseudo[2]
    local previous = open_upvalues[index]
    if previous == nil then
      previous = { [2] = index, [1] = stack }
      open_upvalues[index] = previous
    end
    upvalues[i] = previous
  elseif upvalueType == 2 then
    upvalues[i] = upvals[pseudo[2] + 1]
  end
end`),
  v('CALL', `local ret_list = table_pack(stack[OP_A](table_unpack(stack, OP_A + 1, OP_A + OP_B)))
table_move(ret_list, 1, OP_C, OP_A, stack)`),
  v('CALL_MULTPARAMS', `local ret_list = table_pack(stack[OP_A](table_unpack(stack, OP_A + 1, top)))
local ret_num = ret_list.n
if OP_B == 0 then
  top = OP_A + ret_num - 1
else
  ret_num = OP_B
end
table_move(ret_list, 1, ret_num, OP_A, stack)`),
  v('CALL_MULTRETURN', `local params
if OP_B == 0 or OP_B == 255 then
  params = top - OP_A
else
  params = OP_B - 1
end
local ret_list = table_pack(stack[OP_A](table_unpack(stack, OP_A + 1, OP_A + params)))
top = OP_A + ret_list.n - 1
table_move(ret_list, 1, ret_list.n, OP_A, stack)`),
  v('CALL_MULTRET', `local ret_list = table_pack(stack[OP_A](table_unpack(stack, OP_A + 1, top)))
top = OP_A + ret_list.n - 1
table_move(ret_list, 1, ret_list.n, OP_A, stack)`),
  v('RETURN', `if OP_B == 0 or OP_B == 255 then
  return table_unpack(stack, OP_A, top)
end
return table_unpack(stack, OP_A, OP_A + OP_B - 2)`),
  v('RETURN_MULTRET', 'return table_unpack(stack, OP_A, top)'),
  v('JUMP', 'pc = OP_D'),
  v('JUMPIF', 'if stack[OP_A] then\n  pc = OP_D\nend'),
  v('JUMPIFNOT', 'if not stack[OP_A] then\n  pc = OP_D\nend'),
  v('JUMPIFEQ', 'if stack[OP_A] == stack[auxValues[1]] then\n  pc = OP_D\nend'),
  v('JUMPIFLE', 'if stack[OP_A] <= stack[auxValues[1]] then\n  pc = OP_D\nend'),
  v('JUMPIFLT', 'if stack[OP_A] < stack[auxValues[1]] then\n  pc = OP_D\nend'),
  v('JUMPIFNOTEQ', 'if stack[OP_A] ~= stack[auxValues[1]] then\n  pc = OP_D\nend'),
  v('JUMPIFNOTLE', 'if stack[OP_A] > stack[auxValues[1]] then\n  pc = OP_D\nend'),
  v('JUMPIFNOTLT', 'if stack[OP_A] >= stack[auxValues[1]] then\n  pc = OP_D\nend'),
  v('JUMPXEQKNIL_0', 'if stack[OP_A] == nil then\n  pc = OP_D\nend'),
  v('JUMPXEQKNIL_1', 'if stack[OP_A] ~= nil then\n  pc = OP_D\nend'),
  v('JUMPXEQKB_0_0', 'if stack[OP_A] == false then\n  pc = OP_D\nend'),
  v('JUMPXEQKB_0_1', 'if stack[OP_A] ~= false then\n  pc = OP_D\nend'),
  v('JUMPXEQKB_1_0', 'if stack[OP_A] == true then\n  pc = OP_D\nend'),
  v('JUMPXEQKB_1_1', 'if stack[OP_A] ~= true then\n  pc = OP_D\nend'),
  v('JUMPXEQKN_0', 'if constants[auxValues[1]] == stack[OP_A] then\n  pc = OP_D\nend'),
  v('JUMPXEQKN_1', 'if constants[auxValues[1]] ~= stack[OP_A] then\n  pc = OP_D\nend'),
  v('JUMPXEQKS_0', 'if constants[auxValues[1]] ~= stack[OP_A] then\n  pc = OP_D\nend'),
  v('JUMPXEQKS_1', 'if constants[auxValues[1]] == stack[OP_A] then\n  pc = OP_D\nend'),
  v('ADD', 'stack[OP_A] = stack[OP_B] + stack[OP_C]'),
  v('SUB', 'stack[OP_A] = stack[OP_B] - stack[OP_C]'),
  v('MUL', 'stack[OP_A] = stack[OP_B] * stack[OP_C]'),
  v('DIV', 'stack[OP_A] = stack[OP_B] / stack[OP_C]'),
  v('MOD', 'stack[OP_A] = stack[OP_B] % stack[OP_C]'),
  v('POW', 'stack[OP_A] = stack[OP_B] ^ stack[OP_C]'),
  v('IDIV', 'stack[OP_A] = stack[OP_B] // stack[OP_C]'),
  v('ADDK', 'stack[OP_A] = stack[OP_B] + constants[OP_C]'),
  v('SUBK', 'stack[OP_A] = stack[OP_B] - constants[OP_C]'),
  v('SUBRK', 'stack[OP_A] = constants[OP_B] - stack[OP_C]'),
  v('MULK', 'stack[OP_A] = stack[OP_B] * constants[OP_C]'),
  v('DIVK', 'stack[OP_A] = stack[OP_B] / constants[OP_C]'),
  v('DIVRK', 'stack[OP_A] = constants[OP_B] / stack[OP_C]'),
  v('MODK', 'stack[OP_A] = stack[OP_B] % constants[OP_C]'),
  v('POWK', 'stack[OP_A] = stack[OP_B] ^ constants[OP_C]'),
  v('IDIVK', 'stack[OP_A] = stack[OP_B] // constants[OP_C]'),
  v('AND', `local value = stack[OP_B]
if not not value then
  stack[OP_A] = stack[OP_C]
else
  stack[OP_A] = value
end`),
  v('OR', `local value = stack[OP_B]
if not not value then
  stack[OP_A] = value
else
  stack[OP_A] = stack[OP_C]
end`),
  v('ANDK', `local value = stack[OP_B]
if not not value then
  stack[OP_A] = constants[OP_C]
else
  stack[OP_A] = value
end`),
  v('ORK', `local value = stack[OP_B]
if not not value then
  stack[OP_A] = value
else
  stack[OP_A] = constants[OP_C]
end`),
  v('CONCAT', `local s = ''
for i = OP_B, OP_C do
  s = s .. stack[i]
end
stack[OP_A] = s`),
  v('CONCAT_SINGULAR', 'stack[OP_A] = stack[OP_B] .. stack[OP_B + 1]'),
  v('CONCAT_BIG', `local start = OP_B
local finish = OP_C
while finish > start do
  local write = start
  local read = start
  while read < finish do
    stack[write] = stack[read] .. stack[read + 1]
    write = write + 1
    read = read + 2
  end
  if read == finish then
    stack[write] = stack[read]
    write = write + 1
  end
  finish = write - 1
end
stack[OP_A] = stack[start]`),
  v('NOT', 'stack[OP_A] = not stack[OP_B]'),
  v('MINUS', 'stack[OP_A] = -stack[OP_B]'),
  v('LENGTH', 'stack[OP_A] = #stack[OP_B]'),
  v('SETLIST', `local c = OP_C - 1
if c == -1 then
  c = top - OP_B + 1
end
table_move(stack, OP_B, OP_B + c - 1, auxValues[1], stack[OP_A])`),
  v('SETLIST_MULTRET', 'table_move(stack, OP_B, top, auxValues[1], stack[OP_A])'),
  v('FORNPREP', `local limit = stack[OP_A]
if not ttisnumber(limit) then
  local number = to_number(limit)
  if number == nil then
    exception("invalid 'for' limit (number expected)")
  end
  stack[OP_A] = number
  limit = number
end
local step = stack[OP_A + 1]
if not ttisnumber(step) then
  local number = to_number(step)
  if number == nil then
    exception("invalid 'for' step (number expected)")
  end
  stack[OP_A + 1] = number
  step = number
end
local index = stack[OP_A + 2]
if not ttisnumber(index) then
  local number = to_number(index)
  if number == nil then
    exception("invalid 'for' index (number expected)")
  end
  stack[OP_A + 2] = number
  index = number
end
if step > 0 then
  if not (index <= limit) then pc = OP_D end
else
  if not (limit <= index) then pc = OP_D end
end`),
  v('FORNLOOP', `local limit = stack[OP_A]
local step = stack[OP_A + 1]
local index = stack[OP_A + 2] + step
stack[OP_A + 2] = index
if step > 0 then
  if index <= limit then pc = OP_D end
else
  if limit <= index then pc = OP_D end
end`),
  v('FORGLOOP', `local res = auxValues[1]
top = OP_A + 6
local iterator = stack[OP_A]
if ttisfunction(iterator) then
  local vals = table_pack(iterator(stack[OP_A + 1], stack[OP_A + 2]))
  table_move(vals, 1, res, OP_A + 3, stack)
  if stack[OP_A + 3] ~= nil then
    stack[OP_A + 2] = stack[OP_A + 3]
    pc = OP_D
  else
    pc = pc + 1
  end
else
  local ok, vals = coro_resume(generalized_iterators[inst], iterator, stack[OP_A + 1], stack[OP_A + 2])
  if not ok then
    exception(vals, 0)
  end
  if vals == -2 then
    generalized_iterators[inst] = nil
    pc = pc + 1
  else
    table_move(vals, 1, res, OP_A + 3, stack)
    stack[OP_A + 2] = stack[OP_A + 3]
    pc = OP_D
  end
end`),
  v('FORGPREP', `local iterator = stack[OP_A]
if not ttisfunction(iterator) then
  local loopInstruction = instructions[OP_D]
  if generalized_iterators[loopInstruction] == nil then
    local function gen_iterator(...)
      for ${genericIteratorArguments} in ... do
        coro_yield(${genericIteratorResults})
      end
      coro_yield(-2)
    end
    generalized_iterators[loopInstruction] = coro_create(gen_iterator)
  end
end
pc = OP_D`),
  v('FORGPREP_INEXT', `if not ttisfunction(stack[OP_A]) then
  exception(string_format("attempt to iterate over a %s value", type(stack[OP_A])))
end
pc = OP_D`),
  v('FORGPREP_NEXT', `if not ttisfunction(stack[OP_A]) then
  exception(string_format("attempt to iterate over a %s value", type(stack[OP_A])))
end
pc = OP_D`),
  v('GETVARARGS', `local count = OP_B - 1
if count == -1 then
  count = varargs[1]
  top = OP_A + count - 1
end
table_move(varargs[2], 1, count, OP_A, stack)`),
  v('GETSTACK', 'stack[OP_A] = stack'),
  v('GETENV', 'stack[OP_A] = env'),
  v('GETUPVALS', 'stack[OP_A] = upvals'),
  v('TAILCALL', `local params
if OP_B == 255 then params = top - OP_A else params = OP_B - 1 end
return stack[OP_A](table_unpack(stack, OP_A + 1, OP_A + params))`),
];

function expandVirtual(virtual) {
  if (virtual.kind === 'DECODESTRINGS') {
    return `for i, value in mpairs(constants) do
  if typeof(value) == "string" then
    constants[i] = bitwise_xor_string(OP_A, value)
  end
end`;
  }
  if (virtual.kind === 'POLYMORPHIC') {
    const baseEnum = virtual.instruction?.virtualRef?.enum;
    if (baseEnum === undefined) throw new Error('Polymorphic virtual has no base enum');
    return `pc = pc - 1
local inst = instructions[pc]
inst[6] = ${baseEnum}`;
  }
  if (virtual.kind === 'SUPEROP') {
    return virtual.instructions.map((instruction) => {
      const base = instruction.virtualRef;
      if (!base) throw new Error('Superoperator instruction has no virtual reference');
      return `\ninst = instructions[pc]\npc = pc + 1\n${expandVirtual(base)}`
        .replaceAll('OP_A', 'inst[1]')
        .replaceAll('OP_B', 'inst[2]')
        .replaceAll('OP_C', 'inst[3]')
        .replaceAll('OP_D', 'inst[4]')
        .replaceAll('auxValues', 'inst[7]');
    }).join('\n');
  }
  return virtual.code ?? '';
}

export function virtualCode(virtual) {
  return expandVirtual(virtual);
}
