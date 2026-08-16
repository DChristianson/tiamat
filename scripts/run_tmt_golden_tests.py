#!/usr/bin/env python3
"""Run tiamat_test against all .tmt files and compare outputs to golden files.

The script writes raw program output for each input file into an output directory.
It compares raw output text against raw golden content and exits 0 only if all
tests match.
"""

from __future__ import annotations

import argparse
import difflib
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path


SECTION_DIVIDER_RE = re.compile(r"^\s*;\s*----+\s*$")
SECTION_HEADER_RE = re.compile(r"^\s*;\s*TEST:\s*(.*?)\s*$")


@dataclass(frozen=True)
class Section:
    subject: str
    source: str


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return slug or "section"


def parse_sections(source_text: str) -> list[Section]:
    sections: list[Section] = []
    current_subject: str | None = None
    current_lines: list[str] = []

    section_number = 0

    for line in source_text.splitlines(keepends=True):
        divider = SECTION_DIVIDER_RE.match(line)
        if divider is not None:
            if current_subject is not None:
                sections.append(Section(current_subject, "".join(current_lines)))
                section_number += 1
                current_subject = None
                current_lines = []
            continue

        self_header = SECTION_HEADER_RE.match(line)
        if self_header is not None:
            current_subject = "{:03d}_".format(section_number) + self_header.group(1)
            continue

        if current_subject is not None:
            current_lines.append(line)

    if current_subject is not None:
        sections.append(Section(current_subject, "".join(current_lines)))

    return sections


def find_golden_file(golden_dir: Path, stem: str) -> Path | None:
    candidates = [
        golden_dir / f"{stem}.golden",
        golden_dir / f"{stem}.golden.txt",
        golden_dir / f"{stem}.out",
        golden_dir / f"{stem}.txt",
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate
    return None


def run_one(binary: Path, playback_cycles: int, source_name: str, input_text: str | None = None) -> tuple[int, str]:
    args = [str(binary), "-n", str(playback_cycles), source_name]
    proc = subprocess.run(
        args,
        input=input_text,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        check=False,
    )
    return proc.returncode, proc.stdout


def build_diff_excerpt(expected: str, actual: str, context_lines: int, max_lines: int) -> list[str]:
    expected_lines = expected.splitlines()
    actual_lines = actual.splitlines()
    diff_lines = list(
        difflib.unified_diff(
            expected_lines,
            actual_lines,
            fromfile="golden",
            tofile="output",
            lineterm="",
            n=context_lines,
        )
    )
    if len(diff_lines) <= max_lines:
        return diff_lines
    clipped = diff_lines[:max_lines]
    clipped.append(f"... diff truncated ({len(diff_lines) - max_lines} more lines)")
    return clipped


def main() -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Run tiamat_test on every .tmt file, write outputs, and compare to golden files."
        )
    )
    parser.add_argument(
        "--binary",
        default="build/darwin_arm64/tiamat_test",
        help="Path to tiamat_test executable (default: build/darwin_arm64/tiamat_test)",
    )
    parser.add_argument(
        "--input-dir",
        default="test/tmt",
        help="Directory containing .tmt test files (default: test/tmt)",
    )
    parser.add_argument(
        "--golden-dir",
        default="test/golden",
        help="Directory containing golden files (default: test/golden)",
    )
    parser.add_argument(
        "--output-dir",
        default="test/output",
        help="Directory where run outputs are written (default: test/output)",
    )
    parser.add_argument(
        "--playback-cycles",
        type=int,
        default=2048,
        help="Value passed to tiamat_test -n (default: 2048)",
    )
    parser.add_argument(
        "--fail-on-missing-golden",
        action="store_true",
        help="Treat missing golden files as failures (default behavior: skip).",
    )
    parser.add_argument(
        "--diff-context",
        type=int,
        default=2,
        help="Context lines to include around differences (default: 2)",
    )
    parser.add_argument(
        "--diff-max-lines",
        type=int,
        default=12,
        help="Maximum number of diff lines to print per failed test (default: 12)",
    )
    args = parser.parse_args()

    binary = Path(args.binary)
    input_dir = Path(args.input_dir)
    golden_dir = Path(args.golden_dir)
    output_dir = Path(args.output_dir)

    if not binary.exists():
        print(f"ERROR: binary not found: {binary}", file=sys.stderr)
        return 2
    if not input_dir.exists():
        print(f"ERROR: input dir not found: {input_dir}", file=sys.stderr)
        return 2
    if not golden_dir.exists():
        print(f"ERROR: golden dir not found: {golden_dir}", file=sys.stderr)
        return 2

    output_dir.mkdir(parents=True, exist_ok=True)

    test_files = sorted(input_dir.glob("*.tmt"))
    if not test_files:
        print(f"ERROR: no .tmt files found in {input_dir}", file=sys.stderr)
        return 2

    passed = 0
    failed = 0
    skipped = 0

    used_golden_files: set[Path] = set()

    for test_file in test_files:
        stem = test_file.stem
        source_text = test_file.read_text(encoding="utf-8")
        sections = parse_sections(source_text)

        if not sections:
            out_file = output_dir / f"{stem}.out"
            return_code, output_text = run_one(binary, args.playback_cycles, str(test_file))
            out_file.write_text(output_text, encoding="utf-8")

            if return_code != 0:
                failed += 1
                print(f"FAIL {stem}: tiamat_test exit code {return_code}")
                continue

            golden_file = find_golden_file(golden_dir, stem)
            if golden_file is None:
                if args.fail_on_missing_golden:
                    failed += 1
                    print(f"FAIL {stem}: no golden file found")
                else:
                    skipped += 1
                    print(f"SKIP {stem}: no golden file found")
                continue
            used_golden_files.add(golden_file)

            golden_text = golden_file.read_text(encoding="utf-8")

            if output_text == golden_text:
                passed += 1
                print(f"PASS {stem} (golden: {golden_file.name})")
            else:
                failed += 1
                print(f"FAIL {stem}: output mismatch (golden: {golden_file.name})")
                diff_excerpt = build_diff_excerpt(
                    golden_text,
                    output_text,
                    context_lines=args.diff_context,
                    max_lines=args.diff_max_lines,
                )
                if diff_excerpt:
                    print("  Diff excerpt:")
                    for line in diff_excerpt:
                        print(f"    {line}")
            continue

        seen_slugs: dict[str, int] = {}
        for section in sections:
            slug = slugify(section.subject)
            count = seen_slugs.get(slug, 0) + 1
            seen_slugs[slug] = count
            section_id = f"{stem}__{slug}" if count == 1 else f"{stem}__{slug}_{count}"
            out_file = output_dir / f"{section_id}.out"

            return_code, output_text = run_one(binary, args.playback_cycles, "-", section.source)
            out_file.write_text(output_text, encoding="utf-8")

            if return_code != 0:
                failed += 1
                print(f"FAIL {section_id}: tiamat_test exit code {return_code}")
                continue

            golden_file = find_golden_file(golden_dir, section_id)
            if golden_file is None:
                if args.fail_on_missing_golden:
                    failed += 1
                    print(f"FAIL {section_id}: no golden file found")
                else:
                    skipped += 1
                    print(f"SKIP {section_id}: no golden file found")
                continue
            used_golden_files.add(golden_file)

            golden_text = golden_file.read_text(encoding="utf-8")

            if output_text == golden_text:
                passed += 1
                print(f"PASS {section_id} (golden: {golden_file.name})")
            else:
                failed += 1
                print(f"FAIL {section_id}: output mismatch (golden: {golden_file.name})")
                diff_excerpt = build_diff_excerpt(
                    golden_text,
                    output_text,
                    context_lines=args.diff_context,
                    max_lines=args.diff_max_lines,
                )
                if diff_excerpt:
                    print("  Diff excerpt:")
                    for line in diff_excerpt:
                        print(f"    {line}")

    all_golden_files = set(golden_dir.glob("*.golden")) | set(golden_dir.glob("*.golden.txt")) | set(golden_dir.glob("*.out")) | set(golden_dir.glob("*.txt"))
    unused_golden_files = all_golden_files - used_golden_files
    if unused_golden_files:
        print("\nWARNING: unused golden files:")
        for golden_file in sorted(unused_golden_files):
            print(f"  {golden_file.name}")

    print(
        f"\nSummary: passed={passed} failed={failed} skipped={skipped} total={len(test_files)}"
    )
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
