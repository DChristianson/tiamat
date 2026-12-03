"""Tests of the pitch table generator and the check of the pasted tables."""

import subprocess
import sys
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPTS))
import check_pitch_tables as check
from tiamat_compile_pitch_table import parse_hex

TUNINGS = SCRIPTS.parent / "assets/tunings.json"


def generate(*args):
    return subprocess.run(
        [sys.executable, str(SCRIPTS / "tiamat_compile_pitch_table.py"), str(TUNINGS), *args],
        capture_output=True,
        text=True,
    )


class GeneratorTest(unittest.TestCase):
    RANGE = ("--from-note", "12", "--to-note", "95")

    def test_parse_hex_is_signed(self):
        self.assertEqual(parse_hex("0x7f", 8), 127)
        self.assertEqual(parse_hex("0xffffffe8", 32), -24)

    def test_output_round_trips(self):
        expected = check.expected_tables(check.from_json(TUNINGS))
        for style in ("dasm", "ca65"):
            with self.subTest(style=style):
                result = generate("--pitch-table", "tiuna", "--format", style, *self.RANGE)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(check.compare(result.stdout, expected, check.BEND_KINDS), [])

    def test_byte_directive(self):
        self.assertIn("\n    byte ", generate("--pitch-table", "TIUNA").stdout)
        self.assertIn("\n    .byte ", generate("--pitch-table", "TIUNA", "--format", "ca65").stdout)

    def test_all_tables_by_default(self):
        result = generate()
        self.assertEqual(result.returncode, 0, result.stderr)
        for name in ("TIUNA", "NOSD", "OPT"):
            self.assertIn(f"SCALE_AUDCX_{name}", result.stdout)

    def test_unknown_table(self):
        result = generate("--pitch-table", "nope")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("nope", result.stderr)

    def test_progress_is_not_in_the_output(self):
        self.assertTrue(generate("--pitch-table", "TIUNA").stdout.startswith("NOTE____"))


class CheckTest(unittest.TestCase):
    expected = {"AUDCX": [6, 4], "AUDFX": [29, 2], "FRAQ": [248, 249]}

    def asm(self, audcx="6, 4"):
        values = {"AUDCX": audcx, "AUDFX": "29, 2", "FRAQ": "248, 249"}
        return "".join(
            f"_SCALE_{k}_TIUNA:\nSCALE_{k}_TIUNA = _SCALE_{k}_TIUNA - 1\n"
            + "".join(f"    .byte {x.strip()} ; C_1 (0)\n" for x in v.split(","))
            + "; specials\n    .byte 15 ; KICK\n\n"
            for k, v in values.items()
        )

    def test_match(self):
        self.assertEqual(check.compare(self.asm(), self.expected), [])

    def test_changed_value(self):
        self.assertEqual(check.compare(self.asm("6, 5"), self.expected), ["SCALE_AUDCX_TIUNA[1]: is 5, expected 4"])

    def test_missing_table(self):
        self.assertEqual(len(check.compare("", self.expected)), 3)

    def test_c_table(self):
        text = "const uint8_t SCALE_AUDCX_TIUNA[] = {\n    6, // C_1 (0)\n    4\n};\nconst uint8_t OTHER[] = {\n    9,\n};\n"
        self.assertEqual(check.parse_tables(text), {"AUDCX": [6, 4]})


if __name__ == "__main__":
    unittest.main()
