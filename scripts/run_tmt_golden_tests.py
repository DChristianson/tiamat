#!/usr/bin/env python3
"""Run tiamat_test against all .tmt files and compare outputs to golden files.

The script writes raw program output for each input file into an output directory.
It compares raw output text against raw golden content and exits 0 only if all
tests match.
"""

from __future__ import annotations

import argparse
import difflib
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
OUTPUT_DASH_RE = re.compile(r"^\s*-{3,}\s*$")
PLAYBACK_NOTE_RE = re.compile(r"Ch(?P<ch>\d+):\s*(?P<note>\S+)")
PLAYBACK_EVENT_RE = re.compile(r"^(?P<frame>\d+):\s*Ch(?P<ch>\d+):\s*(?P<note>\S+)")


@dataclass(frozen=True)
class Section:
    subject: str
    source: str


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


def parse_output_sections(text: str) -> list[tuple[str, str]]:
    lines = text.splitlines()
    sections: list[tuple[str, str]] = []
    i = 0
    while i < len(lines) - 1:
        header = lines[i].strip()
        if header and OUTPUT_DASH_RE.match(lines[i + 1]) is not None:
            body_start = i + 2
            j = body_start
            while j < len(lines) - 1:
                maybe_header = lines[j].strip()
                if maybe_header and OUTPUT_DASH_RE.match(lines[j + 1]) is not None:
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

            golden_file = find_golden_file(golden_dir, stem)
            if golden_file is None:
                if return_code != 0:
                    failed += 1
                    print(colorize(f"FAIL {stem}: tiamat_test exit code {return_code}; no golden file found", "red", args.color))
                elif args.fail_on_missing_golden:
                    failed += 1
                    print(colorize(f"FAIL {stem}: no golden file found", "red", args.color))
                else:
                    skipped += 1
                    print(colorize(f"SKIP {stem}: no golden file found", "yellow", args.color))
                continue
            used_golden_files.add(golden_file)

            golden_text = golden_file.read_text(encoding="utf-8")

            if output_text == golden_text:
                passed += 1
                if return_code != 0:
                    print(colorize(f"PASS {stem}: exit code {return_code} with output match (golden: {golden_file.name})", "green", args.color))
                else:
                    print(colorize(f"PASS {stem} (golden: {golden_file.name})", "green", args.color))
            else:
                failed += 1
                if return_code != 0:
                    print(colorize(f"FAIL {stem}: exit code {return_code}; output mismatch (golden: {golden_file.name})", "red", args.color))
                else:
                    print(colorize(f"FAIL {stem}: output mismatch (golden: {golden_file.name})", "red", args.color))
                section_report = build_section_mismatch_report(golden_text, output_text)
                for line in section_report:
                    print(line)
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

            golden_file = find_golden_file(golden_dir, section_id)
            if golden_file is None:
                if return_code != 0:
                    failed += 1
                    print(colorize(f"FAIL {section_id}: tiamat_test exit code {return_code}; no golden file found", "red", args.color))
                elif args.fail_on_missing_golden:
                    failed += 1
                    print(colorize(f"FAIL {section_id}: no golden file found", "red", args.color))
                else:
                    skipped += 1
                    print(colorize(f"SKIP {section_id}: no golden file found", "yellow", args.color))
                continue
            used_golden_files.add(golden_file)

            golden_text = golden_file.read_text(encoding="utf-8")

            if output_text == golden_text:
                passed += 1
                if return_code != 0:
                    print(colorize(f"PASS {section_id}: exit code {return_code} with output match (golden: {golden_file.name})", "green", args.color))
                else:
                    print(colorize(f"PASS {section_id} (golden: {golden_file.name})", "green", args.color))
            else:
                failed += 1
                if return_code != 0:
                    print(colorize(f"FAIL {section_id}: exit code {return_code}; output mismatch (golden: {golden_file.name})", "red", args.color))
                else:
                    print(colorize(f"FAIL {section_id}: output mismatch (golden: {golden_file.name})", "red", args.color))
                section_report = build_section_mismatch_report(golden_text, output_text)
                for line in section_report:
                    print(line)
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
        print(colorize("\nWARNING: unused golden files:", "yellow", args.color))
        for golden_file in sorted(unused_golden_files):
            print(f"  {golden_file.name}")

    summary_text = f"\nSummary: passed={passed} failed={failed} skipped={skipped} total={len(test_files)}"
    if failed == 0:
        print(colorize(summary_text, "green", args.color))
    else:
        print(colorize(summary_text, "red", args.color))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
