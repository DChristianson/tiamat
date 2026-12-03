#!/usr/bin/env python3
"""Run tiamat_test against all .tmt files and compare outputs to golden files.

The script writes raw program output for each input file into an output directory
and compares it to the golden text. A test passes only if the output matches and
tiamat_test exits as expected: 0, or 1 for a section marked with an EXPECT line.

A section may have one EXPECT line directly after its TEST line. It is not part
of the program:

    ; EXPECT: error - reason           must fail to compile
    ; EXPECT: unimplemented - reason   fails to compile today, but should work one day
    ; EXPECT: pending - reason         no golden yet, skip the comparison

A missing golden file is a failure unless the section is pending. Exits 0 if
nothing failed, 1 on any failure, 2 on bad arguments.
"""

from __future__ import annotations

import argparse
import difflib
import fnmatch
import math
import os
import re
import subprocess
import sys
from statistics import mean, median, pstdev
from dataclasses import dataclass
from pathlib import Path


SECTION_DIVIDER_RE = re.compile(r"^\s*;\s*----+\s*$")
SECTION_HEADER_RE = re.compile(r"^\s*;\s*TEST:\s*(.*?)\s*$")
SECTION_EXPECT_RE = re.compile(r"^\s*;\s*EXPECT:\s*(\w+)\s*(?:-\s*(.*?))?\s*$")
EXPECT_PREFIX_RE = re.compile(r"^\s*;\s*EXPECT:")
OUTPUT_DASH_RE = re.compile(r"^\s*-{3,}\s*$")
PLAYBACK_NOTE_RE = re.compile(r"Ch(?P<ch>\d+):\s*(?P<note>\S+)")
PLAYBACK_EVENT_RE = re.compile(r"^(?P<frame>\d+):\s*Ch(?P<ch>\d+):\s*(?P<note>\S+)")


@dataclass(frozen=True)
class Section:
    subject: str
    source: str
    expect: str = "ok"
    reason: str = ""


EXPECTATIONS = ("error", "unimplemented", "pending")
COMPILE_ERROR_EXIT = 1
GOLDEN_SUFFIXES = (".golden", ".golden.txt", ".out", ".txt")


class SectionError(ValueError):
    """A .tmt file has a malformed or misplaced EXPECT line."""


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return slug or "section"


def colorize(text: str, color: str, enabled: bool) -> str:
    if not enabled:
        return text
    codes = {
        "red": "\033[31m",
        "green": "\033[32m",
        "yellow": "\033[33m",
        "cyan": "\033[36m",
        "bold": "\033[1m",
        "reset": "\033[0m",
    }
    return f"{codes[color]}{text}{codes['reset']}"


def parse_sections(source_text: str) -> list[Section]:
    sections: list[Section] = []
    current_subject: str | None = None
    current_lines: list[str] = []

    current_expect = "ok"
    current_reason = ""
    has_expect = False
    section_number = 0

    def finish() -> None:
        if current_subject is not None:
            sections.append(Section(current_subject, "".join(current_lines), current_expect, current_reason))

    for line_number, line in enumerate(source_text.splitlines(keepends=True), 1):
        if SECTION_DIVIDER_RE.match(line) is not None:
            if current_subject is not None:
                finish()
                section_number += 1
                current_subject = None
                current_lines = []
            continue

        header = SECTION_HEADER_RE.match(line)
        if header is not None:
            current_subject = "{:03d}_".format(section_number) + header.group(1)
            current_expect, current_reason, has_expect = "ok", "", False
            continue

        if EXPECT_PREFIX_RE.match(line) is not None:
            expect = SECTION_EXPECT_RE.match(line)
            if expect is None or expect.group(1) not in EXPECTATIONS:
                raise SectionError(f"line {line_number}: EXPECT must be one of {', '.join(EXPECTATIONS)}")
            if current_subject is None or current_lines or has_expect:
                raise SectionError(f"line {line_number}: EXPECT must be directly after a TEST line")
            current_expect, current_reason, has_expect = expect.group(1), expect.group(2) or "", True
            continue

        if current_subject is not None:
            current_lines.append(line)

    finish()
    return sections


def find_golden_file(golden_dir: Path, stem: str) -> Path | None:
    candidates = [golden_dir / f"{stem}{suffix}" for suffix in GOLDEN_SUFFIXES]
    for candidate in candidates:
        if candidate.exists():
            return candidate
    return None


def run_one(
    binary: Path, playback_cycles: int, source_name: str, input_text: str | None = None, timeout: float | None = None
) -> tuple[int | None, str]:
    """Run tiamat_test. The exit code is None if it timed out."""
    args = [str(binary), "-n", str(playback_cycles), source_name]
    try:
        proc = subprocess.run(
            args,
            input=input_text,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            encoding="utf-8",
            errors="replace",
            check=False,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired as e:
        output = e.stdout or b""
        return None, output if isinstance(output, str) else output.decode("utf-8", "replace")
    return proc.returncode, proc.stdout


def exit_problem(expect: str, return_code: int | None) -> str | None:
    """Describe why an exit code is wrong for an expectation, or None if it is right."""
    if return_code is None:
        return "timed out"
    if return_code < 0:
        return f"killed by signal {-return_code}"
    if return_code not in (0, COMPILE_ERROR_EXIT):
        return f"unexpected exit code {return_code}"
    if expect == "ok" and return_code != 0:
        return f"exit code {return_code}; if this is intended, add an EXPECT line"
    if expect in ("error", "unimplemented") and return_code == 0:
        return f"compiled, but is marked EXPECT: {expect}"
    return None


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


def parse_output_sections(text: str) -> list[tuple[str, str]]:
    lines = text.splitlines()
    sections: list[tuple[str, str]] = []
    i = 0
    while i < len(lines) - 1:
        header = lines[i].strip()
        if header and OUTPUT_DASH_RE.match(lines[i + 1]) is not None:
            body_start = i + 2
            j = body_start
            while j < len(lines):
                maybe_header = lines[j].strip()
                if maybe_header and j + 1 < len(lines) and OUTPUT_DASH_RE.match(lines[j + 1]) is not None:
                    break
                j += 1
            body = "\n".join(lines[body_start:j]).rstrip("\n")
            sections.append((header, body))
            i = j
            continue
        i += 1
    return sections


def section_map_with_counts(sections: list[tuple[str, str]]) -> dict[str, str]:
    out: dict[str, str] = {}
    seen: dict[str, int] = {}
    for header, body in sections:
        count = seen.get(header, 0) + 1
        seen[header] = count
        key = header if count == 1 else f"{header}#{count}"
        out[key] = body
    return out


def extract_playback_notes(section_body: str) -> dict[int, list[str]]:
    by_channel: dict[int, list[str]] = {}
    for line in section_body.splitlines():
        m = PLAYBACK_EVENT_RE.search(line)
        if m is None:
            m = PLAYBACK_NOTE_RE.search(line)
        if m is None:
            continue
        ch = int(m.group("ch"))
        note = m.group("note")
        by_channel.setdefault(ch, []).append(note)
    return by_channel


def extract_playback_frames(section_body: str) -> dict[int, list[int]]:
    by_channel: dict[int, list[int]] = {}
    for line in section_body.splitlines():
        m = PLAYBACK_EVENT_RE.search(line)
        if m is None:
            continue
        ch = int(m.group("ch"))
        frame = int(m.group("frame"))
        by_channel.setdefault(ch, []).append(frame)
    return by_channel


def affine_fit(x_vals: list[int], y_vals: list[int]) -> tuple[float, float, float] | None:
    n = min(len(x_vals), len(y_vals))
    if n < 2:
        return None
    x = [float(v) for v in x_vals[:n]]
    y = [float(v) for v in y_vals[:n]]
    x_bar = mean(x)
    y_bar = mean(y)
    var_x = sum((xi - x_bar) * (xi - x_bar) for xi in x)
    if var_x == 0.0:
        return None
    cov_xy = sum((x[i] - x_bar) * (y[i] - y_bar) for i in range(n))
    slope = cov_xy / var_x
    intercept = y_bar - slope * x_bar
    residuals = [y[i] - (intercept + slope * x[i]) for i in range(n)]
    rmse = math.sqrt(sum(r * r for r in residuals) / n)
    return intercept, slope, rmse


def interval_stats(frames: list[int]) -> dict[str, float] | None:
    if len(frames) < 2:
        return None
    deltas = [frames[i] - frames[i - 1] for i in range(1, len(frames))]
    return {
        "mean": mean(deltas),
        "median": median(deltas),
        "std": pstdev(deltas),
    }


def build_section_mismatch_report(expected: str, actual: str) -> list[str]:
    report: list[str] = []

    exp_map = section_map_with_counts(parse_output_sections(expected))
    act_map = section_map_with_counts(parse_output_sections(actual))
    if not exp_map and not act_map:
        return report

    exp_keys = set(exp_map)
    act_keys = set(act_map)
    missing = sorted(exp_keys - act_keys)
    added = sorted(act_keys - exp_keys)
    changed = sorted(k for k in (exp_keys & act_keys) if exp_map[k] != act_map[k])

    report.append("  Section analysis:")
    if missing:
        report.append(f"    missing sections: {', '.join(missing)}")
    if added:
        report.append(f"    extra sections: {', '.join(added)}")
    if changed:
        report.append(f"    changed sections: {', '.join(changed)}")
    if not missing and not added and not changed:
        report.append("    no section-level differences detected")

    playback_key = next((k for k in changed if k.lower().startswith("test playback")), None)
    if playback_key is not None:
        report.append("  Test playback note sequence analysis:")
        exp_notes = extract_playback_notes(exp_map[playback_key])
        act_notes = extract_playback_notes(act_map[playback_key])
        exp_frames = extract_playback_frames(exp_map[playback_key])
        act_frames = extract_playback_frames(act_map[playback_key])
        channels = sorted(set(exp_notes) | set(act_notes))
        if not channels:
            report.append("    no ChN note entries found")
        for ch in channels:
            e = exp_notes.get(ch, [])
            a = act_notes.get(ch, [])
            if e == a:
                report.append(f"    Ch{ch}: notes match ({len(e)} entries)")
                continue
            mismatch_idx: int | None = None
            for idx, (ev, av) in enumerate(zip(e, a)):
                if ev != av:
                    mismatch_idx = idx
                    break
            if mismatch_idx is None:
                if len(e) != len(a):
                    report.append(
                        f"    Ch{ch}: sequence length differs expected={len(e)} actual={len(a)}"
                    )
                else:
                    report.append(f"    Ch{ch}: sequence differs")
            else:
                report.append(
                    "    Ch{ch}: first mismatch at index {idx} expected={exp} actual={act} "
                    "(expected_len={elen} actual_len={alen})".format(
                        ch=ch,
                        idx=mismatch_idx,
                        exp=e[mismatch_idx],
                        act=a[mismatch_idx],
                        elen=len(e),
                        alen=len(a),
                    )
                )

        report.append("  Test playback frame timing analysis:")
        frame_channels = sorted(set(exp_frames) | set(act_frames))
        if not frame_channels:
            report.append("    no frame-stamped ChN entries found")
        for ch in frame_channels:
            ef = exp_frames.get(ch, [])
            af = act_frames.get(ch, [])
            if not ef or not af:
                report.append(
                    f"    Ch{ch}: missing frame series expected_len={len(ef)} actual_len={len(af)}"
                )
                continue

            n = min(len(ef), len(af))
            fit = affine_fit(ef, af)
            if fit is None:
                report.append(
                    f"    Ch{ch}: insufficient data for affine fit (expected_len={len(ef)} actual_len={len(af)})"
                )
            else:
                intercept, slope, rmse = fit
                report.append(
                    "    Ch{ch}: affine fit actual ~= a + b*expected, a={a:.3f} b={b:.6f} rmse={rmse:.3f} using n={n}"
                    .format(ch=ch, a=intercept, b=slope, rmse=rmse, n=n)
                )

            e_stats = interval_stats(ef)
            a_stats = interval_stats(af)
            if e_stats is None or a_stats is None:
                report.append(f"    Ch{ch}: insufficient data for interval stats")
            else:
                report.append(
                    "    Ch{ch}: interval stats expected(mean={em:.3f}, median={emd:.3f}, std={es:.3f}) "
                    "actual(mean={am:.3f}, median={amd:.3f}, std={as_:.3f})"
                    .format(
                        ch=ch,
                        em=e_stats["mean"],
                        emd=e_stats["median"],
                        es=e_stats["std"],
                        am=a_stats["mean"],
                        amd=a_stats["median"],
                        as_=a_stats["std"],
                    )
                )
                report.append(
                    "    Ch{ch}: interval deltas mean_diff={md:.3f} median_diff={mdd:.3f} std_diff={sd:.3f}"
                    .format(
                        ch=ch,
                        md=a_stats["mean"] - e_stats["mean"],
                        mdd=a_stats["median"] - e_stats["median"],
                        sd=a_stats["std"] - e_stats["std"],
                    )
                )

    return report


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
        "--timeout",
        type=float,
        default=10.0,
        help="Seconds allowed for each test (default: 10)",
    )
    parser.add_argument(
        "--only",
        metavar="GLOB",
        help="Run only tests whose name matches this pattern.",
    )
    parser.add_argument(
        "--update",
        action="store_true",
        help=(
            "Write the output of each mismatched test to its golden file. Tests that exit "
            "unexpectedly are never updated. Combine with --only, and review the diff."
        ),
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
    parser.add_argument(
        "--color",
        dest="color",
        action="store_true",
        default=None,
        help="Force ANSI color output.",
    )
    parser.add_argument(
        "--no-color",
        dest="color",
        action="store_false",
        help="Disable ANSI color output.",
    )
    args = parser.parse_args()

    if args.color is None:
        args.color = sys.stdout.isatty() and not os.environ.get("NO_COLOR")

    binary = Path(args.binary)
    input_dir = Path(args.input_dir)
    golden_dir = Path(args.golden_dir)
    output_dir = Path(args.output_dir)

    if not binary.exists():
        print(colorize(f"ERROR: binary not found: {binary}", "red", args.color), file=sys.stderr)
        return 2
    if not input_dir.exists():
        print(colorize(f"ERROR: input dir not found: {input_dir}", "red", args.color), file=sys.stderr)
        return 2
    if not golden_dir.exists():
        print(colorize(f"ERROR: golden dir not found: {golden_dir}", "red", args.color), file=sys.stderr)
        return 2

    output_dir.mkdir(parents=True, exist_ok=True)

    test_files = sorted(input_dir.glob("*.tmt"))
    if not test_files:
        print(colorize(f"ERROR: no .tmt files found in {input_dir}", "red", args.color), file=sys.stderr)
        return 2

    tests: list[tuple[str, Section, Path | None]] = []
    for test_file in test_files:
        try:
            sections = parse_sections(test_file.read_text(encoding="utf-8"))
        except SectionError as e:
            print(colorize(f"ERROR: {test_file}: {e}", "red", args.color), file=sys.stderr)
            return 2
        if not sections:
            tests.append((test_file.stem, Section(test_file.stem, ""), test_file))
            continue
        seen_slugs: dict[str, int] = {}
        for section in sections:
            slug = slugify(section.subject)
            count = seen_slugs.get(slug, 0) + 1
            seen_slugs[slug] = count
            test_id = f"{test_file.stem}__{slug}" if count == 1 else f"{test_file.stem}__{slug}_{count}"
            tests.append((test_id, section, None))

    if args.only:
        tests = [t for t in tests if fnmatch.fnmatch(t[0], args.only)]
        if not tests:
            print(colorize(f"ERROR: no tests match {args.only}", "red", args.color), file=sys.stderr)
            return 2

    passed = 0
    failed = 0
    skipped = 0
    unimplemented = 0
    updated = 0
    used_golden_files: set[Path] = set()

    for test_id, section, whole_file in tests:
        if whole_file is not None:
            return_code, output_text = run_one(binary, args.playback_cycles, str(whole_file), timeout=args.timeout)
        else:
            return_code, output_text = run_one(binary, args.playback_cycles, "-", section.source, timeout=args.timeout)
        (output_dir / f"{test_id}.out").write_text(output_text, encoding="utf-8")

        golden_file = find_golden_file(golden_dir, test_id)
        if golden_file is not None:
            used_golden_files.add(golden_file)
        reason = f" ({section.reason})" if section.reason else ""
        problem = exit_problem(section.expect, return_code)

        if section.expect == "pending":
            if problem is None and golden_file is not None:
                problem = "has a golden file, but is marked EXPECT: pending"
            if problem is not None:
                failed += 1
                print(colorize(f"FAIL {test_id}: {problem}{reason}", "red", args.color))
            else:
                skipped += 1
                print(colorize(f"SKIP {test_id}: pending{reason}", "yellow", args.color))
            continue

        golden_text = golden_file.read_text(encoding="utf-8") if golden_file is not None else None
        if problem is None and golden_text == output_text:
            if section.expect == "unimplemented":
                unimplemented += 1
                print(colorize(f"XFAIL {test_id}: unimplemented{reason}", "yellow", args.color))
            else:
                passed += 1
                print(colorize(f"PASS {test_id} (golden: {golden_file.name})", "green", args.color))
            continue

        if args.update and problem is None:
            target = golden_file or golden_dir / f"{test_id}.out"
            target.write_text(output_text, encoding="utf-8")
            used_golden_files.add(target)
            updated += 1
            print(colorize(f"UPDATED {test_id} (golden: {target.name})", "cyan", args.color))
            continue

        failed += 1
        problems = [problem] if problem is not None else []
        if golden_text is None:
            problems.append("no golden file found")
        elif golden_text != output_text:
            problems.append(f"output mismatch (golden: {golden_file.name})")
        print(colorize(f"FAIL {test_id}: {'; '.join(problems)}{reason}", "red", args.color))
        if golden_text is not None and golden_text != output_text:
            for line in build_section_mismatch_report(golden_text, output_text):
                print(line)
            print("  Diff excerpt:")
            for line in build_diff_excerpt(
                golden_text, output_text, context_lines=args.diff_context, max_lines=args.diff_max_lines
            ):
                print(f"    {line}")

    if not args.only:
        all_golden_files = {f for suffix in GOLDEN_SUFFIXES for f in golden_dir.glob(f"*{suffix}")}
        unused_golden_files = all_golden_files - used_golden_files
        if unused_golden_files:
            print(colorize("\nWARNING: unused golden files:", "yellow", args.color))
            for golden_file in sorted(unused_golden_files):
                print(f"  {golden_file.name}")

    summary_text = (
        f"\nSummary: passed={passed} failed={failed} skipped={skipped} "
        f"unimplemented={unimplemented} updated={updated} total={len(tests)}"
    )
    print(colorize(summary_text, "green" if failed == 0 else "red", args.color))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
