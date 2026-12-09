#!/usr/bin/env python3
"""Convert the 7800 editor font (src/a78/repl_font.s) to an NES pattern table (8 KB CHR).

repl_font.s holds 8 rows (FONT_GX_7 .. FONT_GX_0) of 256 bytes, one byte per character in
7800 160A mode: 4 pixels of 2 bits, the leftmost in bits 7-6. Row 0 is the top line of a
glyph (capitals use rows 0-4, descenders reach row 6). Each 160A pixel is two screen pixels wide, so a glyph becomes an 8x8 NES tile by
doubling every pixel horizontally. Tile N of the left pattern table is ASCII character N
(0..127); plane 0 carries the glyph and plane 1 is empty, so text uses palette color 1.
Tile $80 is a solid block (a cursor) and the rest of the 8 KB is zero.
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
    if sorted(rows) != list(range(8)) or any(len(r) < 128 for r in rows.values()):
        sys.exit('%s: expected FONT_GX_7..FONT_GX_0 with 128+ bytes each' % path)
    return rows


def glyph(rows, ch):
    """8 bytes, top line first, each an 8-pixel line with the leftmost pixel in bit 7."""
    lines = []
    for y in range(8):
        b = rows[y][ch]
        line = 0
        for p in range(4):
            if (b >> (6 - 2 * p)) & 3:
                line |= 0xC0 >> (2 * p)
        lines.append(line)
    return lines


def main():
    if len(sys.argv) != 3:
        sys.exit('usage: a78_font_to_chr.py <repl_font.s> <out.chr>')
    rows = read_rows(sys.argv[1])
    chr_rom = bytearray(8192)
    for ch in range(128):
        chr_rom[ch * 16:ch * 16 + 8] = bytes(glyph(rows, ch))
    chr_rom[0x80 * 16:0x80 * 16 + 8] = b'\xff' * 8
    with open(sys.argv[2], 'wb') as f:
        f.write(chr_rom)


if __name__ == '__main__':
    main()
