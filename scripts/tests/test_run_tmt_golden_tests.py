"""Tests of the golden test runner, with a stub in place of tiamat_test."""

import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import run_tmt_golden_tests as runner

# The stub echoes its program, and obeys words in it.
STUB = """#!{python}
import os, signal, sys, time
name = sys.argv[-1]
src = sys.stdin.read() if name == "-" else open(name).read()
print(src, end="", flush=True)
if "HANG" in src: time.sleep(30)
if "CRASH" in src: os.kill(os.getpid(), signal.SIGTERM)
if "BAD" in src: sys.exit(1)
if "ODD" in src: sys.exit(3)
"""

DIV = ";-------\n"


class ParseSectionsTest(unittest.TestCase):
    def test_no_markers(self):
        self.assertEqual(runner.parse_sections("a b c\n; comment\n"), [])

    def test_sections(self):
        text = "; intro\n" + DIV + "; TEST: One\na\n\n" + DIV + "; TEST: two\n; note\nb"
        self.assertEqual(
            runner.parse_sections(text),
            [runner.Section("000_One", "a\n\n"), runner.Section("001_two", "; note\nb")],
        )

    def test_expect_is_not_part_of_the_program(self):
        for expect in runner.EXPECTATIONS:
            section, = runner.parse_sections(f"; TEST: t\n; EXPECT: {expect} - why - not\nb\n")
            self.assertEqual(section, runner.Section("000_t", "b\n", expect, "why - not"))

    def test_expect_does_not_carry_over(self):
        first, second = runner.parse_sections(f"; TEST: a\n; EXPECT: error\nx\n{DIV}; TEST: b\ny\n")
        self.assertEqual((first.expect, second.expect), ("error", "ok"))

    def test_bad_expect(self):
        for text in (
            "; TEST: t\n; EXPECT: eror\nb\n",
            "; TEST: t\n; EXPECT:\nb\n",
            "; TEST: t\nb\n; EXPECT: error\n",
            "; EXPECT: error\n; TEST: t\nb\n",
            "; TEST: t\n; EXPECT: error\n; EXPECT: pending\nb\n",
        ):
            with self.subTest(text=text), self.assertRaises(runner.SectionError):
                runner.parse_sections(text)


class ReportTest(unittest.TestCase):
    def test_slugify(self):
        self.assertEqual(runner.slugify("000_A + b!"), "000_a_b")
        self.assertEqual(runner.slugify("!!"), "section")

    def test_affine_fit(self):
        intercept, slope, rmse = runner.affine_fit([0, 10, 20], [5, 25, 45])
        self.assertAlmostEqual(intercept, 5)
        self.assertAlmostEqual(slope, 2)
        self.assertAlmostEqual(rmse, 0)
        self.assertIsNone(runner.affine_fit([1], [1]))
        self.assertIsNone(runner.affine_fit([1, 1], [1, 2]))

    def test_playback_report(self):
        head = "Test playback\n-----\n"
        report = "\n".join(
            runner.build_section_mismatch_report(
                head + "000: Ch0:  c4\n010: Ch0:  d4\n", head + "000: Ch0:  c4\n020: Ch0:  e4\n"
            )
        )
        self.assertIn("Ch0: first mismatch at index 1 expected=d4 actual=e4", report)
        self.assertIn("b=2.000000", report)


class RunnerTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for name in ("tmt", "golden"):
            (self.root / name).mkdir()
        self.stub = self.root / "stub"
        self.stub.write_text(STUB.format(python=sys.executable))
        self.stub.chmod(0o755)

    def tmt(self, name, text):
        (self.root / "tmt" / f"{name}.tmt").write_text(text)

    def golden(self, name, text):
        (self.root / "golden" / name).write_text(text)

    def run_main(self, *extra):
        argv = ["x", "--binary", str(self.stub), "--no-color"]
        for opt in ("input", "golden", "output"):
            folder = {"input": "tmt"}.get(opt, opt)
            argv += [f"--{opt}-dir", str(self.root / folder)]
        out = io.StringIO()
        with mock.patch.object(sys, "argv", argv + list(extra)):
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
                code = runner.main()
        return code, out.getvalue()

    def check(self, code, *expected, args=()):
        actual, out = self.run_main(*args)
        self.assertEqual(actual, code, out)
        for text in expected:
            self.assertIn(text, out)

    def section(self, body, expect="", golden=None):
        self.tmt("s", f"; TEST: t\n{expect}{body}")
        if golden is not None:
            self.golden("s__000_t.out", golden)

    def test_whole_file(self):
        self.tmt("a", "c d\n")
        self.golden("a.out", "c d\n")
        self.check(0, "PASS a", "passed=1 failed=0")

    def test_sections_and_total(self):
        self.tmt("a", f"; TEST: t\nx\n{DIV}; TEST: t\ny\n")
        self.golden("a__000_t.out", "x\n")
        self.golden("a__001_t.out", "y\n")
        self.check(0, "passed=2", "total=2")

    def test_golden_suffixes(self):
        for suffix in runner.GOLDEN_SUFFIXES:
            with self.subTest(suffix=suffix):
                self.golden(f"a{suffix}", "")
                found = runner.find_golden_file(self.root / "golden", "a")
                self.assertEqual(found.name, f"a{suffix}")
                found.unlink()

    def test_mismatch(self):
        self.section("a\n", golden="b\n")
        self.check(1, "output mismatch", "-b", "+a")

    def test_missing_golden_fails(self):
        self.section("a\n")
        self.check(1, "no golden file found")

    def test_matching_output_with_wrong_exit_fails(self):
        for word, message in (("BAD", "exit code 1"), ("ODD", "exit code 3"), ("CRASH", "signal 15")):
            with self.subTest(word=word):
                self.section(f"{word}\n", golden=f"{word}\n")
                self.check(1, message)

    def test_timeout(self):
        self.section("HANG\n", golden="HANG\n")
        self.check(1, "timed out", args=("--timeout", "1"))

    def test_expected_error(self):
        self.section("BAD\n", "; EXPECT: error\n", "BAD\n")
        self.check(0, "passed=1")

    def test_expected_error_still_compares_output(self):
        self.section("BAD\n", "; EXPECT: error\n", "other\n")
        self.check(1, "output mismatch")

    def test_expected_error_does_not_allow_a_crash(self):
        for word in ("CRASH", "ODD"):
            self.section(f"{word}\n", "; EXPECT: error\n", f"{word}\n")
            self.check(1, "failed=1")

    def test_unimplemented(self):
        self.section("BAD\n", "; EXPECT: unimplemented - soon\n", "BAD\n")
        self.check(0, "XFAIL", "(soon)", "passed=0", "unimplemented=1")

    def test_unexpected_success_fails(self):
        for expect in ("error", "unimplemented"):
            self.section("a\n", f"; EXPECT: {expect}\n", "a\n")
            self.check(1, "compiled, but is marked")

    def test_pending(self):
        self.section("a\n", "; EXPECT: pending - later\n")
        self.check(0, "SKIP", "(later)", "skipped=1")

    def test_pending_with_golden_fails(self):
        self.section("a\n", "; EXPECT: pending\n", "a\n")
        self.check(1, "has a golden file")

    def test_pending_crash_fails(self):
        self.section("CRASH\n", "; EXPECT: pending\n")
        self.check(1, "signal 15")

    def test_unused_golden_warns(self):
        self.section("a\n", golden="a\n")
        self.golden("old.out", "")
        self.check(0, "unused golden files", "old.out")

    def test_update(self):
        self.section("a\n", golden="b\n")
        self.check(0, "updated=1", args=("--update",))
        self.check(0, "passed=1")

    def test_update_creates_missing(self):
        self.section("a\n")
        self.check(0, "updated=1", args=("--update",))
        self.assertEqual((self.root / "golden/s__000_t.out").read_text(), "a\n")

    def test_update_never_records_a_bad_exit(self):
        for word in ("BAD", "CRASH"):
            self.section(f"{word}\n", golden="b\n")
            self.check(1, "updated=0", args=("--update",))
            self.assertEqual((self.root / "golden/s__000_t.out").read_text(), "b\n")

    def test_only(self):
        self.tmt("a", "x\n")
        self.tmt("b", "y\n")
        self.golden("a.out", "x\n")
        self.golden("b.out", "wrong\n")
        self.check(0, "total=1", args=("--only", "a*"))
        self.check(2, "no tests match", args=("--only", "zz"))

    def test_malformed_file(self):
        self.section("a\n", "; EXPECT: nonsense\n")
        self.check(2, "EXPECT must be")

    def test_missing_binary(self):
        self.stub.unlink()
        self.check(2, "binary not found")

    def test_no_inputs(self):
        self.check(2, "no .tmt files")


if __name__ == "__main__":
    unittest.main()
