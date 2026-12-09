"""Tests of the Enkidu (NES) audio table generator."""

import sys
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPTS))
import nes_audio_tables as tables


def decode(data: bytes, level: int = tables.DMC_START_LEVEL) -> list[int]:
    """The DMC's output levels for a sample, as the hardware plays it."""
    levels = []
    for byte in data:
        for bit in range(8):
            if byte >> bit & 1:
                level += 2 if level <= 125 else 0
            else:
                level -= 2 if level >= 2 else 0
            levels.append(level)
    return levels


class PeriodTableTest(unittest.TestCase):
    def test_a4_is_the_standard_ntsc_period(self):
        # A4 is note 46: the well-known NTSC pulse period for 440 Hz is 253, the table holds it + 1
        self.assertEqual(tables.period_table()[45], 254)

    def test_every_note_fits_the_triangle_and_falls(self):
        periods = tables.period_table()
        self.assertEqual(len(periods), 84)
        self.assertLess(periods[0] // 2 - 1, 0x800)  # C1 on the triangle fits 11 bits
        self.assertTrue(all(a > b for a, b in zip(periods, periods[1:])))


class DmcSampleTest(unittest.TestCase):
    def test_lengths_fit_the_length_register(self):
        for name, data in tables.drum_samples():
            with self.subTest(name):
                self.assertEqual(len(data) % 16, 1)
                self.assertLess((len(data) - 1) // 16, 256)

    def test_samples_end_near_the_start_level(self):
        for name, data in tables.drum_samples():
            with self.subTest(name):
                levels = decode(data)
                self.assertLessEqual(abs(levels[-1] - tables.DMC_START_LEVEL), 2)
                # the DMC moves 2 levels a sample, so noisy drums can't swing far: kick and
                # snare are loud, the cymbals much quieter, but none is silent
                swing = max(levels) - min(levels)
                self.assertGreater(swing, 40 if name in ("kick", "snare") else 12)

    def test_generation_is_deterministic(self):
        self.assertEqual(tables.render(), tables.render())

    def test_render_aligns_each_sample(self):
        text = tables.render()
        for name in tables.DRUMS:
            self.assertIn(f".align 64\ndmc_{name}:", text)


if __name__ == "__main__":
    unittest.main()
