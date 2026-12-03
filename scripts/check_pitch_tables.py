#!/usr/bin/env python3
"""Check the pitch tables pasted into the audio drivers against assets/tunings.json.

Compares the 84 pitched notes of the TIUNA table, and the 7800 driver's pitch bend
deltas, which come from the same values. The percussion entries that
follow them are written by hand and are not checked. Exits 1 on any difference.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

from tiamat_compile_pitch_table import encode_deltas, encode_pitch_table, from_json

ROOT = Path(__file__).resolve().parent.parent
TABLE = "TIUNA"
# C_1 to B_7
FROM_NOTE = 12
TO_NOTE = 95
KINDS = ("AUDCX", "AUDFX", "FRAQ")
BEND_KINDS = KINDS + ("DELTALO", "DELTAHI")
A78_DRIVER = "src/a78/audio_driver.s"
SOURCES = (
    A78_DRIVER,
    "src/a26_demos/audio_driver.s",
    "src/a26_demos/_tunings.asm",
    "src/a26_elf/audio_driver.c",
)

LABEL_RE = re.compile(r"^(?:const uint8_t )?_?SCALE_(\w+)_" + TABLE + r"(?:\[\] = \{|:| = )")
VALUE_RE = re.compile(r"^\s*(?:\.?byte\s+)?(\d+)\s*(?:,\s*)?(?:(?:;|//).*)?$")
COMMENT_RE = re.compile(r"^\s*(?:;|//)|^\s*$")


def parse_tables(text: str) -> dict[str, list[int]]:
    """Read the byte tables that follow each SCALE_ label, in assembly or C."""
    tables: dict[str, list[int]] = {}
    current: list[int] | None = None
    for line in text.splitlines():
        label = LABEL_RE.match(line)
        if label is not None:
            current = tables.setdefault(label.group(1), [])
            continue
        value = VALUE_RE.match(line)
        if value is not None and current is not None:
            current.append(int(value.group(1)))
        elif COMMENT_RE.match(line) is None:
            current = None
    return tables


def expected_tables(tunings: dict) -> dict[str, list[int]]:
    audcx, audfx, frac, _ = encode_pitch_table(tunings[TABLE], FROM_NOTE, TO_NOTE)
    deltas = encode_deltas(audfx, frac)
    return dict(zip(BEND_KINDS, (audcx, audfx, frac, [d & 0xFF for d in deltas], [d >> 8 for d in deltas])))


def compare(text: str, expected: dict[str, list[int]], kinds: tuple[str, ...] = KINDS) -> list[str]:
    problems = []
    tables = parse_tables(text)
    for kind in kinds:
        want = expected[kind]
        got = tables.get(kind, [])
        if len(got) < len(want):
            problems.append(f"SCALE_{kind}_{TABLE}: found {len(got)} entries, expected at least {len(want)}")
        for i, (g, w) in enumerate(zip(got, want)):
            if g != w:
                problems.append(f"SCALE_{kind}_{TABLE}[{i}]: is {g}, expected {w}")
    return problems


def main() -> int:
    expected = expected_tables(from_json(ROOT / "assets/tunings.json"))
    failed = False
    for source in SOURCES:
        kinds = BEND_KINDS if source == A78_DRIVER else KINDS
        problems = compare((ROOT / source).read_text(encoding="utf-8"), expected, kinds)
        print(f"{'FAIL' if problems else 'PASS'} {source}")
        for problem in problems:
            print(f"  {problem}")
        failed = failed or bool(problems)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
