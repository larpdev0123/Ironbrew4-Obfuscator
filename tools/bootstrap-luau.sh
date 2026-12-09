#!/usr/bin/env bash
set -euo pipefail

# Ironbrew4 reads native Luau 0.685 bytecode (version 6). Build the matching
# compiler/runtime outside excluded cache directories so checkout snapshots and
# fresh clones keep working. Requires git, make, and a C++17 compiler.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="0.685"
WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/ironbrew4-luau.XXXXXX")"
trap 'rm -rf "$WORKDIR"' EXIT

git clone --depth 1 --branch "$VERSION" https://github.com/luau-lang/Luau.git "$WORKDIR/Luau"
make -C "$WORKDIR/Luau" config=release -j"${JOBS:-2}" luau-compile luau

mkdir -p "$ROOT/tools/luau"
cp "$WORKDIR/Luau/luau-compile" "$ROOT/tools/luau/luau-compile"
cp "$WORKDIR/Luau/luau" "$ROOT/tools/luau/luau"
chmod +x "$ROOT/tools/luau/luau-compile" "$ROOT/tools/luau/luau"

"$ROOT/tools/luau/luau-compile" --help >/dev/null
printf 'Ironbrew4 native Luau %s tools are ready.\n' "$VERSION"
