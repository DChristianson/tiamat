#!/usr/bin/env python3
"""Generate the Enkidu (NES) audio driver's tables as a ca65 include file.

    nes_audio_tables.py <out.inc>

Writes:
  - nes_period_<region>_lo/hi, for NTSC, PAL and Dendy: for TIAMAT notes 1..84 (C1..B7), the
    CPU clock divided by 16 times the note's equal-tempered frequency (A4 = 440 Hz), rounded.
    That is the pulse channels' period + 1; the triangle's is half of it, less 1. The driver
    plays from the one for the machine it finds itself on.
  - DMC drum samples (kick, hihat, snare, crash, ride: TIAMAT's drum codes 85-89, in that
    order), synthesized here and delta-encoded for the DMC at rate DMC_RATE. The DMC moves its
    level by 2 a sample, so it can't follow bright noise: the kick and snare come out loud, the
    cymbals quiet (at any rate). The noise channel suits those better. Each starts on a
    64-byte boundary ($4012 addresses) and is 16n + 1 bytes long ($4013 lengths), and the
    encoder starts from DMC level 64, which the driver sets at boot.

Pure Python, so the build needs nothing beyond python3.
"""

from __future__ import annotations

import math
import random
import sys

NTSC_CPU_HZ = 1789773
# CPU clocks the ROM tells apart at boot (detect_region): one period table each
REGIONS = (("ntsc", NTSC_CPU_HZ), ("pal", 1662607), ("dendy", 1773448))
NOTE_COUNT = 84            # notes 1..84 are C1..B7
NOTE_1_MIDI = 24           # C1
DMC_RATE = 9               # $4010 rate index: 11186 Hz on NTSC
DMC_RATES_NTSC = [4182, 4710, 5264, 5593, 6258, 7046, 7919, 8363,
                  9420, 11186, 12604, 13983, 16885, 21307, 24858, 33144]
DMC_START_LEVEL = 64


def note_hz(note: int) -> float:
    return 440.0 * 2 ** ((note - 1 + NOTE_1_MIDI - 69) / 12)


def period_table(cpu_hz: int = NTSC_CPU_HZ) -> list[int]:
    """CPU clock / (16 f) for notes 1..NOTE_COUNT: the pulse period + 1."""
    return [round(cpu_hz / (16 * note_hz(n))) for n in range(1, NOTE_COUNT + 1)]


# ------------------------------------------------------------------ DMC drums

def _decay(t: float, seconds: float) -> float:
    return math.exp(-t * 5.0 / seconds)


def synth_drum(name: str, rate: int) -> list[float]:
    """A drum as samples in -1..1."""
    rng = random.Random(name)  # deterministic: the ROM must build the same every time
    out: list[float] = []
    if name == "kick":
        n, phase = int(rate * 0.14), 0.0
        for i in range(n):
            t = i / rate
            phase += 2 * math.pi * (45 + 110 * math.exp(-t * 30)) / rate
            out.append(math.sin(phase) * _decay(t, 0.14))
    elif name == "hihat":
        n, last = int(rate * 0.05), 0.0
        for i in range(n):
            white = rng.uniform(-1, 1)
            out.append((white - last) * 0.6 * _decay(i / rate, 0.05))  # high-passed
            last = white
    elif name == "snare":
        n = int(rate * 0.16)
        for i in range(n):
            t = i / rate
            # the DMC can follow the 185 Hz body but not the noise, so the body carries it
            tone = math.sin(2 * math.pi * 185 * t) * _decay(t, 0.09)
            out.append(0.5 * rng.uniform(-1, 1) * _decay(t, 0.16) + 0.9 * tone)
    elif name == "crash":
        n, last = int(rate * 0.40), 0.0
        for i in range(n):
            white = rng.uniform(-1, 1)
            out.append((white - 0.5 * last) * 0.6 * _decay(i / rate, 0.40))
            last = white
    elif name == "ride":
        n = int(rate * 0.22)
        partials = (523.0, 1187.0, 1931.0, 2783.0)
        for i in range(n):
            t = i / rate
            ping = sum(math.sin(2 * math.pi * f * t) for f in partials) / len(partials)
            out.append((0.7 * ping + 0.2 * rng.uniform(-1, 1)) * _decay(t, 0.22))
    else:
        raise ValueError(name)
    return out


def dmc_encode(samples: list[float]) -> bytes:
    """1-bit delta encoding: each bit, LSB first, moves the 7-bit level by +2 (1) or -2 (0).
    Padded with alternating bits to 16n + 1 bytes, which hold the level."""
    level = DMC_START_LEVEL
    bits: list[int] = []
    for s in samples:
        target = DMC_START_LEVEL + s * 60
        if target > level and level <= 125:
            bits.append(1)
            level += 2
        else:
            bits.append(0)
            if level >= 2:
                level -= 2
    # walk back to the start level, so the next sample (and the other channels'
    # loudness, which the DMC level affects) starts from the same place
    while abs(level - DMC_START_LEVEL) > 1:
        up = level < DMC_START_LEVEL
        bits.append(1 if up else 0)
        level += 2 if up else -2
    while len(bits) % 8:
        bits.append(len(bits) & 1)
    while (len(bits) // 8) % 16 != 1:
        bits.extend([1, 0, 1, 0, 1, 0, 1, 0])
    out = bytearray()
    for i in range(0, len(bits), 8):
        out.append(sum(bit << j for j, bit in enumerate(bits[i:i + 8])))
    return bytes(out)


DRUMS = ("kick", "hihat", "snare", "crash", "ride")


def drum_samples(rate: int = DMC_RATES_NTSC[DMC_RATE]) -> list[tuple[str, bytes]]:
    return [(name, dmc_encode(synth_drum(name, rate))) for name in DRUMS]


# ------------------------------------------------------------------ output

def bytes_lines(data: bytes | list[int], per_line: int = 16) -> list[str]:
    return ["        .byte " + ", ".join(f"${b:02X}" for b in data[i:i + per_line])
            for i in range(0, len(data), per_line)]


def render() -> str:
    drums = drum_samples()
    lines = [
        "; Generated by scripts/nes_audio_tables.py: do not edit.",
        "",
        f"NES_NOTE_COUNT = {NOTE_COUNT}",
        f"NES_DMC_RATE = {DMC_RATE}",
        f"NES_DMC_START_LEVEL = {DMC_START_LEVEL}",
        f"NES_DRUM_COUNT = {len(DRUMS)}",
        "",
        "        .segment \"AUDIO\"",
    ]
    for region, hz in REGIONS:
        periods = period_table(hz)
        lines += [
            f"; {region.upper()} clock / (16 f) for notes 1..84 (C1..B7)",
            f"nes_period_{region}_lo:",
            *bytes_lines([p & 0xFF for p in periods], 12),
            f"nes_period_{region}_hi:",
            *bytes_lines([p >> 8 for p in periods], 12),
        ]
    lines += [
        "",
        "        .segment \"DMC\"",
        "; DMC drums, each 64-byte aligned and 16n + 1 bytes long",
    ]
    for name, data in drums:
        lines += [
            "        .align 64",
            f"dmc_{name}:  ; {len(data)} bytes",
            *bytes_lines(data),
        ]
    lines += [
        "",
        "        .segment \"AUDIO\"",
        "; $4012 address and $4013 length of each drum, in TIAMAT drum code order",
        "nes_dmc_address:",
        "        .byte " + ", ".join(f"<((dmc_{n} - $C000) / 64)" for n in DRUMS),
        "nes_dmc_length:",
        "        .byte " + ", ".join(f"{(len(d) - 1) // 16}" for _, d in drums),
        "",
    ]
    return "\n".join(lines)


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("usage: nes_audio_tables.py <out.inc>")
    with open(sys.argv[1], "w") as f:
        f.write(render())


if __name__ == "__main__":
    main()
