#!/bin/sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/src/c"
TESTS="$ROOT/tests"

cc -std=c11 -O2 -I"$SRC" "$TESTS/test_tiamat.c" "$SRC/tiamat.c" -o "$TESTS/test_tiamat"
echo "Compiled tests/test_tiamat"
