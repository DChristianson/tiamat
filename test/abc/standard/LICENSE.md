# Examples from the ABC 2.1 standard

These files are examples from *The abc music standard 2.1* (December 2011) by Chris Walshaw,
<https://abcnotation.com/wiki/abc:standard:v2.1>, copied verbatim, one example per file, in
December 2026. They are the blocks of music in sections 3.2 to 4.20; the standard's tables and its
syntax templates (`<notes>`) are left out, and so is `[DD]` (4.17), which `../spec/4.17d_unison_and_length`
already covers.

## License

The standard is published on the abcnotation.com wiki, whose content is licensed under the
[Creative Commons Attribution-NonCommercial-ShareAlike 3.0 Unported](https://creativecommons.org/licenses/by-nc-sa/3.0/)
license (CC BY-NC-SA 3.0). The `.abc` files here are under that license, and so are the goldens made
from them (`.tmt`, `.rt.abc`, `.warn`). They are test data: nothing else in this repository is
under this license, and the build does not use or ship them.

Attribution: examples from "The abc music standard 2.1" by Chris Walshaw, abcnotation.com, CC BY-NC-SA 3.0.

## Files

| File | Section | Line of the wiki source (`?do=export_raw`) |
| --- | --- | --- |
| `3.02a_inline_fields.abc` | 3.2 | 795 |
| `3.02b_inline_fields.abc` | 3.2 | 797 |
| `4.04a_broken_rhythm.abc` | 4.4 | 880 |
| `4.04b_broken_rhythm.abc` | 4.4 | 883 |
| `4.04c_broken_rhythm.abc` | 4.4 | 886 |
| `4.05a_rests.abc` | 4.5 | 903 |
| `4.05b_rests.abc` | 4.5 | 906 |
| `4.09a_endings.abc` | 4.9 | 1007 |
| `4.11a_ties_and_slurs.abc` | 4.11 | 1054 |
| `4.11b_ties_and_slurs.abc` | 4.11 | 1060 |
| `4.14a_decorations.abc` | 4.14 | 1119 |
| `4.14b_decorations.abc` | 4.14 | 1188 |
| `4.15a_symbol_lines.abc` | 4.15 | 1208 |
| `4.15b_symbol_lines.abc` | 4.15 | 1214 |
| `4.15c_symbol_lines.abc` | 4.15 | 1218 |
| `4.17a_chords.abc` | 4.17 | 1256 |
| `4.17b_chords.abc` | 4.17 | 1260 |
| `4.17c_chords.abc` | 4.17 | 1274 |
| `4.19a_annotations.abc` | 4.19 | 1319 |
| `4.20a_construct_order.abc` | 4.20 | 1327 |
| `4.20b_construct_order.abc` | 4.20 | 1332 |

A `<case>.opts.json` next to an example records a check that does not hold for it, with the reason
(see `../README.md`).
