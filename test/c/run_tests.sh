#!/bin/sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$ROOT/src/c"
TESTS="$ROOT/test/c"

cc -std=c11 -O2 -I"$SRC" "$TESTS/test_tiamat.c" "$SRC/tiamat.c" -o "$TESTS/test_tiamat"
echo "Compiled test/c/test_tiamat"
