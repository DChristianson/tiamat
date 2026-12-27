#!/usr/bin/env python3
"""Convert the 7800 editor font (src/a78/repl_font.s) to an NES pattern table (8 KB CHR).

repl_font.s holds 8 rows (FONT_GX_7 .. FONT_GX_0) of 256 bytes, one byte per character in
7800 320A mode: 1 bit per pixel, the leftmost in bit 7. Row 0 is the top line of a
glyph (capitals use rows 0-4, descenders reach row 6). 
"""
import re
import sys


def read_rows(path):
    rows = {}
    current = None
    with open(path) as f:
        for line in f:
            label = re.match(r'\s*FONT_GX_(\d):', line)
            if label:
                current = int(label.group(1))
                rows[current] = []
                continue
            if current is not None and '.byte' in line:
                body = line.split('.byte', 1)[1].split(';', 1)[0]
                rows[current] += [int(v.strip().lstrip('$'), 16) for v in body.split(',') if v.strip()]
    if sorted(rows) != list(range(8)) or any(len(r) < 256 for r in rows.values()):
        sys.exit('%s: expected FONT_GX_7..FONT_GX_0 with 256+ bytes each' % path)
    return rows


def glyph(rows, ch):
    """8 bytes, top line first, each an 8-pixel line with the leftmost pixel in bit 7."""
    lines = []
    for y in range(8):
        lines.append(rows[y][ch])
    return lines


def main():
    if len(sys.argv) != 3:
        sys.exit('usage: a78_font_to_chr.py <repl_font.s> <out.chr>')
    rows = read_rows(sys.argv[1])
    chr_rom = bytearray(8192)
    for ch in range(256):
        chr_rom[ch * 16:ch * 16 + 8] = bytes(glyph(rows, ch))
    with open(sys.argv[2], 'wb') as f:
        f.write(chr_rom)


if __name__ == '__main__':
    main()
