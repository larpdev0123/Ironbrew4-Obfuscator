# Ironbrew4

**Ironbrew4** adalah port JavaScript dari mesin obfuscator Luau Ironbrew. Port ini mempertahankan alur utama Ironbrew3:

```text
source Luau
  -> preprocessing macro
  -> luau-compile --binary -g2 -O1
  -> baca bytecode Luau
  -> lift / rebuild ke IR
  -> transform constant, string, polymorphic, dan superoperator
  -> serialize module
  -> generate VM Luau + binary dispatch tree
  -> wrap string/number + minify
  -> watermark
```

Engine-nya berjalan di Node.js; compiler Luau native tetap digunakan seperti pada sistem asli. Nama engine, watermark, CLI, paket, dan API sudah menggunakan **Ironbrew4**.

## Status port

Stage 1 sudah runnable dan memiliki regression suite untuk pipeline bytecode/VM di atas. Pipeline sumber berbasis AST Loretta pada C# (modulizer, control-flow flattener, opaque predicate, dan AST rewriter lain) belum diport penuh. Karena itu output JavaScript tidak dimaksudkan identik byte-per-byte dengan output C#; tujuan Stage 1 adalah mempertahankan perilaku eksekusi dan mesin obfuscator inti.

## Kebutuhan

- Node.js 18 atau lebih baru
- Native **Luau 0.685** (`luau-compile` dan `luau`)
- Linux/macOS dengan `git`, `make`, dan compiler C++17 jika ingin membangun tools native

Repository ini menyertakan binary Linux di `tools/luau/`. Untuk membangun ulang:

```bash
./tools/bootstrap-luau.sh
```

Script tersebut mengunduh tag Luau `0.685`, membangun `luau-compile` dan `luau`, lalu menyimpannya di `tools/luau/` (bukan direktori cache yang bisa hilang dari snapshot).

Alternatifnya, pasang Luau 0.685 di `PATH` atau set environment variable:

```bash
export LUAU_COMPILE=/path/to/luau-compile
export LUAU=/path/to/luau
```

> Bytecode versi selain 3–6 ditolak. Saat ini compiler yang divalidasi adalah Luau 0.685 dengan bytecode versi 6.

## Instalasi

```bash
npm install
npm test
```

Tidak ada dependency runtime npm.

## CLI

```bash
node bin/ironbrew4.js input.lua output.lua
node bin/ironbrew4.js input.lua output.lua --seed demo --no-watermark
node bin/ironbrew4.js input.lua output.lua --pretty
node bin/ironbrew4.js --version
```

Opsi CLI:

| Opsi | Fungsi |
| --- | --- |
| `--luau-compile <path>` | Path compiler Luau |
| `--seed <value>` | Seed deterministik |
| `--no-watermark` | Hilangkan watermark |
| `--pretty` | Pertahankan formatting yang lebih terbaca |
| `--version` | Tampilkan versi Ironbrew4 |

Tanpa argumen file, CLI memakai `tests/input.lua` dan menulis `obfuscated.lua`.

## API JavaScript

```js
import { obfuscate, obfuscateOrThrow, obfuscateFile } from 'ironbrew4';

const result = await obfuscate(source, {
  seed: 'demo',
  version: 'free',
});

if (!result.success) {
  console.error(result.message);
} else {
  console.log(result.output);
}

// Versi yang melempar error:
const output = await obfuscateOrThrow(source, { seed: 'demo' });

// Versi file:
await obfuscateFile('input.lua', 'output.lua', { seed: 'demo' });
```

`obfuscate()` tidak melempar error untuk kegagalan compile/obfuscation; hasilnya berbentuk:

```js
{
  success: false,
  output: null,
  message: '...',
  error: Error
}
```

### Opsi API

| Opsi | Default | Keterangan |
| --- | --- | --- |
| `version` | `'free'` | Hanya `free` yang didukung |
| `seed` | crypto-random | String, number, atau `Uint8Array` untuk output deterministik |
| `luauCompile` | auto-detect | Path `luau-compile` |
| `watermark` | `true` | Watermark Ironbrew4 |
| `pretty` | `false` | Tidak minify |
| `polymorphics` | `true` | Generate virtual polymorphic |
| `superOperators` | `true` | Generate superoperator |
| `encryptStrings` | `true` | XOR constant string di dalam VM |
| `pushNumbers` | `true` | Wrap number tingkat root melalui vararg |
| `deadVirtuals` | 8–25 | Jumlah dead branch pada dispatch tree |
| `id` | `0` | ID yang disisipkan ke module constants |

API lain yang diekspor: `compileLuau`, `readModule`, `Opcode`, `opcodeName`, `Random`, `IronbrewError`, `BytecodeError`, `CompilationError`, dan `UnsupportedBytecodeError`.

## Macro

Preprocessor mendukung macro berikut dengan argumen literal:

- `IB_ENCRYPT("text")`
- `IB_ENC_NUM(42)`, termasuk angka negatif dan pecahan
- `IB_CIPHER_ROT13("text")`
- `IB_ENCODING_BASE64("text")`
- `IB_HASH_MD5("text")`
- `IB_HASH_SHA1("text")`
- `IB_HASH_SHA256("text")`
- `IB_HASH_SHA384("text")`
- `IB_HASH_SHA512("text")`

Parentheses berlebih dan comment di sekitar argumen literal didukung, misalnya:

```lua
local value = IB_ENC_NUM(((-12.5)))
local text = IB_CIPHER_ROT13(( -- comment
  "hello"
))
```

Hash mengikuti input ASCII seperti implementasi C#. `IB_ENC_NUM` menggunakan S-box 16 putaran dan skala `100000000`; angka negatif dienkripsi berdasarkan magnitude lalu tanda diterapkan saat dekripsi agar round-trip tetap benar.

## Struktur engine

| Direktori | Tanggung jawab |
| --- | --- |
| `src/preprocessor.js` | Macro dan literals |
| `src/compiler/luau.js` | Wrapper compiler native |
| `src/bytecode/` | Reader bytecode dan soft IR |
| `src/rebuild/` | Lifter, jump/import mapping, rebuilder |
| `src/ir/` | Opcode, instruction, prototype, module |
| `src/obfuscate/` | Transform VM |
| `src/vm/` | Lexer, serializer, virtual machine, script builder, literal wrapper |
| `tools/luau/` | Tools native Luau 0.685 |
| `tests/` | Unit, integration, dan fixture validation |

## Validasi

```bash
npm run test:unit
npm run test:integration
npm run test:validation
npm run lint
```

Fixture validation mengacu ke `ironbrew3-main/src/Ironbrew3.Validation/Tests/`:

- **Staging: 22/22**
- **Conformance: 18/18** untuk fixture yang bisa dijalankan native
- `Conformance/knownIssues.lua` otomatis di-skip karena fixture aslinya sendiri gagal di runtime Luau native

Integration test membandingkan stdout native sebelum dan sesudah obfuscation, termasuk macro, angka negatif, batas angka, determinisme seed, BOM, error API, CLI, dan seluruh fixture di atas.

## Batasan saat ini

- Hanya versi `Free` yang tersedia; `FiveM` tidak didukung.
- Pass AST Loretta yang disebut pada bagian status port belum diimplementasikan penuh.
- Compiler native Luau tetap menjadi dependency eksternal.
- Output menggunakan PRNG JavaScript sendiri, sehingga seed yang sama menghasilkan output identik di JavaScript tetapi tidak sama dengan output C#.

## Lisensi

Port ini mempertahankan lisensi Ironbrew3 asli. Lihat [LICENSE](LICENSE).
