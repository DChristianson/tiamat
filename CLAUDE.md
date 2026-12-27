# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

TIAMAT is a music programming language and runtime for the Atari 2600/7800 (TIA sound chip). The
core compiler/interpreter is portable C, cross-compiled to three targets: a native host binary (for
testing), an Atari 2600 "ELF" cartridge (ARM, via vcs2600's ELF loader), and an Atari 7800 cartridge
(6502, via cc65). The language is documented in `reference.md` (the full reference, with the
Strudel/Tidal-inspired syntax that is not implemented listed at the end), `note_arithmetic.md`,
`settings.md` and `ring_tuning.md`, with a summary in `README.md`. These describe implemented behavior;
when they and the compiler source (`src/c/tiamat.c`) disagree, the compiler and the golden tests win.

Plans live in `plans/`: `TODO.lst` (the high-level goals), and one `<name>_plan.md` per larger piece of
work (`abc_translator_plan.md`, `enkidu_plan.md`, `tia_sample_editor_plan.md`, ...). Put new plans there.

## Build

Top-level `Makefile` orchestrates everything:

```
make build            # build-host, build-host-5ch, build-a26-lib, build-a78-lib, build-nes-lib, build-a26-elf, build-a78, build-a26-demos, build-nes, build-tests
make build-host       # host (gcc) library, for running tests
make build-host-5ch   # host tiamat_test with MAX_CHANNELS=5 (as on the NES), in build/<host>_5ch/
make build-a26-elf    # Atari 2600 ELF cartridge (requires arm-none-eabi-gcc)
make build-a78        # Atari 7800 cartridge (requires a git build of cc65)
make build-a26-demos  # 2600 demo/test .a26 ROMs (dasm and ca65) for NTSC/PAL60
make build-tests      # builds and runs the C unit tests
make test-scripts     # Python script tests + pitch table check
make test-abc         # ABC <-> TIAMAT translator tests (node), with tiamat_test as the oracle
make test-tia         # TIA calibration ROM in Stellerator's worker (node, headless) against its model
make test-tia-sample  # the sample editor's converter against goldens, and its player ROM in Stellerator (node, headless)
make test-env         # the 6502 envelope events and step against the C, in a 2600 ROM in Stellerator (node, headless)
make test-golden      # host build + unit tests + test-scripts + test-abc + test-tia + test-tia-sample + test-env + golden-file regression suites (2 and 5 channels)
make site             # ROM builds + assemble the static web site into build/site/
make check-tools      # prints the resolved path and version of every external tool
make clean            # rm -rf build/
```

The core library `src/c/` is built by a parametric Makefile keyed on `TARGET`:

```
make -C src/c build                  # TARGET defaults to <platform>_<arch>, e.g. darwin_arm64 (gcc)
make -C src/c build TARGET=a78_6502  # cc65 toolchain (cl65/ar65)
make -C src/c build TARGET=a26_elf   # arm-none-eabi-gcc, ARMv6-M
```

Each target's objects/libs land in `build/<TARGET>/`. `a78_6502` and `a26_elf` builds pass extra
`-D` flags (e.g. `REPL_BUFFER_COLS`/`REPL_BUFFER_ROWS`) and only produce `build-a26-elf`/`libtiamat.a`
(no host tests). The a78 and a26_elf platform directories (`src/a78/`, `src/a26_elf/`) each link their
own `main.c`/drivers against `libtiamat.a` from `src/c`.

The `.a26` demo ROMs (`src/a26_demos/Makefile`) are assembled with `dasm` (not part of the C
toolchain) or ca65/ld65 into `build/a26_demos/`. `publish/` is a gitignored folder of old dated ROM
snapshots that the build no longer writes; leave it alone unless asked.

### Toolchain

External tools are declared once in `tools.mk` (included by every Makefile) and found on PATH by
default. Per-machine locations go in a gitignored `local.mk` at the repo root (absolute paths; see
`local.mk.example`), or on the make command line. `make check-tools` shows what resolved. Always build
through `make`, never by invoking a tool found elsewhere on disk, and never download or clone a missing
tool without asking. If a tool is missing, report it; new tools get added to `tools.mk`, here, and to
the CI workflow.

- `cc65` (`CL65`/`CA65`/`LD65`/`AR65`, or `CC65_BIN` for their directory). Needs a git build newer
  than the V2.19 release, which has no `atari7800` target (Homebrew's stable `cc65` is too old), with
  the `atari7800` and `nes` runtime libraries built (`make check-tools` checks for both).
- `dasm` (`DASM`), 2.20.x.
- `arm-none-eabi-gcc` with newlib (`ARM_CC`/`ARM_AR`, or `ARM_BIN`), for `build-a26-lib`/`build-a26-elf`.
- `node` (`NODE`), 20 or newer, for `make test-abc`, `make test-tia` and `make test-tia-sample`. The translator and its tests use no npm packages.
- `curl`, `unzip`, `shasum` (`CURL`/`UNZIP`/`SHASUM`), for `make site`'s downloads of the pinned EmulatorJS
  bundle (`emulatorjs.mk`) and of onnxruntime-web and the SCNet model (`onnx.mk`). Emscripten is not needed here: the fork's CI builds the cores.

CI (`.github/workflows/build.yml`) builds cc65 and dasm from pinned commits, sets up node with a pinned
`actions/setup-node`, writes a `local.mk`
pointing at them, then runs `make build` and `make test-golden` and uploads the ROMs. Bump the pins
there when the toolchain version changes.

## Tests

Unit tests are host-only (`gcc` target). From `src/c`:

```
make -C src/c test                       # builds and runs the unit tests listed below
```

`src/c/Makefile`'s `test` target explicitly runs `token_parse_notes_test`, `scales_test`, `envelope_test`,
`gauntlet_test` and `repl_test` (against `test/repl/repl_test.out`); every `*.test.c` (e.g. `tiamat.test.c`)
builds into its own `_test` binary in `build/<TARGET>/`. To run a specific one directly:

```
make -C src/c build && build/darwin_arm64/tiamat_test -n 2048 test/tmt/example_00_korobeiniki.tmt
```

(`darwin_arm64` here is the default host TARGET — substitute your platform's if different.)

### Golden/regression tests

The real functional test suite is golden-file based, driven by `scripts/run_tmt_golden_tests.py`
against the `tiamat_test` binary:

```
python3 scripts/run_tmt_golden_tests.py \
    --binary build/darwin_arm64/tiamat_test \
    --input-dir test/tmt --golden-dir test/golden --output-dir test/output
```

- `test/tmt/*.tmt` are TIAMAT source programs. A `.tmt` file with no `; TEST: ...` / `;----` section
  markers is run as a whole program against a golden file named after its stem; a file with markers
  (see `test_05_syntax.tmt` for the format) is split into named sub-sections, each compiled/run and
  compared independently against `test/golden/<stem>__<slugified_section_name>.out`.
- `test/tmt_5ch/` holds programs for five channels (`ch2:`-`ch4:`), run against the `MAX_CHANNELS=5`
  build (`make -C src/c tiamat_test CHANNELS=5` -> `build/<host>_5ch/tiamat_test`) with goldens in
  `test/golden_5ch/` and output in `test/output_5ch/`; `make test-golden` runs both suites.
- Output is written to `test/output/` and diffed against `test/golden/`. On mismatch the script prints
  a section-by-section diff plus playback note/timing analysis (per-channel note sequence diffing and
  an affine fit of expected-vs-actual frame timing) to make timing regressions legible.
- Golden files are the source of truth for compiler/runtime *behavior* — when intentionally changing
  compiled output or playback timing, regenerate/update the specific golden file(s) rather than hand-editing,
  and check the diff explains itself (note sequence and/or timing shift) before assuming it's correct.
- A section that is not supposed to run cleanly has an `; EXPECT: error|unimplemented|pending - reason`
  line directly after its `; TEST:` line. The runner strips it from the program. `error` and
  `unimplemented` sections must fail to compile with the golden output (`unimplemented` is reported as
  XFAIL); `pending` sections have no golden yet.
- The script fails (nonzero exit) on any mismatch, unexpected exit code, timeout or missing golden;
  treat a nonzero exit as a real regression signal. It only warns about unused golden files.
- `; INPUT: frame p0 p1` comments in a program script the paddles (0..31) for `tiamat_test`; the compiler
  ignores them. Volume, bend, adsr and tempo are logged only when they change.
- `--only GLOB` limits the run. `--update` rewrites the goldens of mismatched tests, but never for an
  unexpected exit; use it with `--only`.

### ABC translator tests

`make test-abc` runs `scripts/run_abc_tests.mjs` (see `test/abc/README.md`). It checks the translator in
`site/js/tiamat-abc.js` three ways: ABC cases in `test/abc/<folder>/` (our `spec/` fragments, the standard's
own examples in `standard/`, and O'Neill's tunes in `corpus/oneills/`, each with its own license) against `.tmt`, `.rt.abc` and
`.warn` goldens, with `tiamat_test` playing each translated program as an oracle; `test/tmt` programs
translated to ABC (`test/abc/tmt2abc/`); and the JS evaluator against the playback log in every golden
in `test/golden/` (exceptions with reasons in `test/abc/evaluator_skip.txt`). It takes `--only GLOB`
and `--update` like the golden runner; review the diff of regenerated goldens the same way.

### TIA calibration tests

`make test-tia` runs `scripts/run_tia_calibrate_tests.mjs`: the calibration ROM (`src/a26_demos/calibrate.s`)
in Stellerator's own emulation worker, `js/stellerator.js`, loaded headless into a node `vm` by
`scripts/stellerator_node.mjs` (it speaks the worker's RPC messages and turns the rate limit off). The raw TIA
capture must match the model in `site/js/tia-calibrate.js` sample for sample, on both CPU models, and the
analysis is also checked on synthetic captures. A mismatch means the ROM, the model or the vendored emulator
changed.

### Envelope tests

The envelope presets (`env=`, `src/c/envelope.c`) are checked three ways. `envelope_test` (`src/c/envelope.test.c`)
plays presets 0 and 1 against the envelope from before presets, frame for frame, and checks the table and the
release rules. `test/tmt/test_15_envelopes.tmt` logs each preset's level (`tiamat_test` prints `chN level L` once a
channel plays a preset from 2 up, so older goldens have no level lines). `make test-env` checks the 6502 copies (the 7800's, which Enkidu includes too)
of the events and the step (`src/a78/envelope_event.inc`, `src/a78/envelope_step.inc`): `envelope_test --envtest
build/envtest` writes a script of events (a rest at every frame of every preset's attack, then random notes, rests and
cuts) with the C levels for them and a hash of the C state after each event, from its own copy of `envelope.c` whose
rows 14 and 15 are test rows (a sustain with a set release rate, which no preset has yet); `src/a26_demos/envtest.s`
runs the 6502 on channel 1 for that script, plays the levels as AUDV0, and plays 15 from any event whose state hash
differs; `scripts/run_env_tests.mjs` runs it in Stellerator headless and compares, on both CPU models.


`make test-tia-sample` runs `scripts/run_tia_sample_tests.mjs` on the sample editor's converter, `site/js/tia-sample.js`:
property checks, then synthetic sources converted with several settings against `test/tia_sample/<case>.json` (metrics
and a hash of the bytes). It takes `--only GLOB` and `--update`. Bump `TiaSample.VERSION` whenever the same source and
settings give other bytes: kept conversions record it, and the page marks those made by another version. Then it
builds conversions into the player ROMs (`src/a26_demos/samplay.s`, and the same source built as the codec player,
`samcodec`, the synth player, `samsynth`, and the mixed player, `sammix`) and runs them in Stellerator headless: every kernel, codec and cart must
play exactly what `TiaSample.render` predicts; for the synth and mixed players that is `TiaSample.ToneChannel`, a port of
6502.ts's tone generator, on random registers in every AUDC mode. Its stress runs set the frame to 1-3 pairs of lines, so the player's slow paths meet on one line. The worst
lines end at cycle 73, the most allowed (K2N), 71 (K1B), 71 (KC2's decoding line; KC1's is 66) and 72 (KM's S2 step), so a change that
adds a cycle to K2N, 2 to KM, or 3 to the others, fails the tests.
## Architecture

### Compiler/runtime core (`src/c/`)

- `tiamat.c`/`tiamat.h` — the compiler and IL (intermediate language) interpreter. TIAMAT source is
  compiled token-by-token into a compact byte-coded IL (`IL_CYCLE`, `IL_ALTER`, `IL_OP`, `IL_BCNE`,
  `IL_STOP`, etc. — see `tiamat.h`) representing patterns as loops with skip/branch instructions
  (`SKIP`/`GATE0`/`GATE1`/`BCNE`/`CYCLE`, documented informally in `README.md`). `[...]` sequences and
  `<...>` alternators both compile to cycle/branch structures; operators like `*` (repeat), `@`/`!`
  (stretch), and `?` (skip) rewrite the most-recently-emitted cycle in place rather than emitting new
  code, which is why the compiler tracks an operator-precedence stack alongside the output IL queue
  (mirrored in the Python prototype `scripts/archive/compile_tiamat.py`, which is a reference/experimental
  implementation of the same compilation scheme, not something the C code depends on).
- `scales.c`/`scales.h`, `notes.h` — note/pitch tables, scale definitions, and note arithmetic
  (semitone/octave add-sub, mod-N key arithmetic).
- `envelope.c`/`envelope.h` — the envelope presets (`env=`, or `adsr=`): one 16-byte row each (a header with
  the sustain step and the release, then steps of level and length), and the per-channel state that
  `update_channels` sets at each note, rest or drum (`envelope_note`, `envelope_rest`, `envelope_cut`: C on the ELF
  and host; on the 7800, `ENVELOPE_EVENTS_ASM=1` in `src/a78/config.mk` leaves them out for the 6502 in
  `src/a78/envelope_event.s`/`envelope_event.inc`, about a third the size; Enkidu does the same, including
  `envelope_event.inc` from `src/nes/envelope.s`). The driver steps it once a frame:
  `envelope_step.c` in C (ELF, host), `src/a78/envelope_step.inc` in 6502 (7800, and Enkidu, once per playback tick).
  `plans/envelope_presets_plan.md`.
- `repl.c`/`repl.h` — shared REPL/editor logic (cursor movement, buffer editing, status display) used
  by both cartridge frontends.
- `platform.h` — central place for cross-target config: `MAX_CHANNELS`, `MAX_PROGRAM_SIZE`,
  `REPL_BUFFER_ROWS/COLS`, buffer sizes, and macros that shim out `assert`/`packed`/debug printing
  differently for `__CC65__` vs. host/ARM builds. Most "why is this behavind a flag" questions about
  the core lib are answered here.
- `*.test.c` — each compiles to its own standalone test binary (see Tests above); `tiamat.test.c` in
  particular doubles as the `tiamat_test` CLI used by the golden test runner (`-n`/`--playback-cycles`
  flag, reads a `.tmt` file or `-` for stdin).

### Platform frontends

- `src/a26_elf/` — Atari 2600 cartridge using the ELF/vcs2600 execution model (`vcsLib.h`,
  `audio_driver.c`, `main.c`). Links against `libtiamat.a` built with `TARGET=a26_elf`.
- `src/a78/` — Atari 7800 cartridge, mixed C/6502-assembly (`audio_driver.s`, `audio_interrupt.s`,
  `crt0.s`, `repl_dll.s`, `repl_font.s`, `palette.s`). Built with cc65 (`cl65`/`ca65`), linked via
  `tiamat.cfg`. Links against `libtiamat.a` built with `TARGET=a78_6502`.
- `src/a26_demos/` — standalone 2600 demos/test ROMs independent of the C library: `tiamat.asm`
  (the original 2600 player) and `keytest.asm` (controller tester) are assembled with `dasm`;
  `notetest.s`, `portamento.s` (AUDF sweep with a hex scale and pitch marker), `freqsync.s`
  (alternates two AUDF values every N scanlines, editable on screen, to test divider sync) and
  `calibrate.s` (the sample editor's calibration ROM: a stream of AUDV pairs in 2-line steps, with a
  `TIACAL` header the page and tests read, and a clockslide probe of the audio sample points; it must
  not write RSYNC, which in 6502.ts shifts the sample points) and `samplay.s` (the sample editor's
  player: a 4K template, linked by `a26_samplay.cfg` with its data area at `$F000-$FCFF` and a `TIAPLY`
  header, which `TiaSample.buildRom` fills and repeats for F8/F6; kernels for 1, 2, 4 and 8 lines a write
  and, for one channel, two writes a line (K2N, whose worst line has no cycle to spare), every line timed
  to the cycle; built with `CODEC_PLAYER` defined it is `samcodec`, the player for the compressed codecs,
  linked by `a26_samcodec.cfg`: data at `$F000-$FBFF`, the codec's 256-byte state table at `$FC00`, and a
  generic kernel per code width, KC2 and KC1 for 2- and 1-bit codes, from one macro; built with
  `SYNTH_PLAYER` it is `samsynth`, the resynthesis player (plan section 12), linked by `a26_samsynth.cfg` (data at
  `$F000-$FBFF`, 768 updates a bank), which writes AUDC, AUDF and AUDV of both channels from 4-byte updates every
  few pairs of lines, at fixed cycles: KS, or for finer pitch KF (every 8 pairs or more), which services each
  channel every second line as TIunA does, the AUDF byte's top 3 bits a fraction in eighths; built with `MIX_PLAYER` it is `sammix`, the mixed player
  (plan section 12, "The mixed player"), linked by `a26_samplay.cfg`: kernel KM, channel 0's AUDC, AUDV and AUDF from a 2-byte update
  every `units` pairs of lines (even), channel 1 a 4-bit sample through AUDV1 every pair, the two interleaved in the order its B
  lines read them; the Makefile's `<name>_SRC`/`<name>_DEFINES` build
  them from `samplay.s`) are ca65/ld65 builds, some linked with this directory's copies
  of the 7800 audio driver/interrupt. A ROM can name its own linker config with `<name>_CFG`.
- `src/nes/` — Enkidu, the NES/Famicom port (`plans/enkidu_plan.md`). `enkidu.nes` is the editor, with 5
  channels (`MAX_CHANNELS=5`): a TNROM cart (MMC3, `mmc3.cfg`: 128 KB PRG,
  8 KB CHR, 8 KB battery-backed PRG-RAM at `$6000`) built with cc65's `nes` target against
  `libtiamat.a` from `TARGET=nes_6502` (`config.mk`: a 32 x 24 buffer, `__TRACK_ROW_STATUS__`,
  `REPL_EXAMPLE_LOADER`). The code sees PRG banks 12-15 as one linear 32 KB; banks 0-11 are data,
  read through `bank_peek` (`nmi.s`), which maps one at `$8000` for a moment, so the NMI and
  `bank_peek` live in `HICODE` above `$A000` (link-time asserts). Bank 0 holds the example library,
  read by `repl_example_open`/`repl_example_next` (`main.c`). Working state stays in the console's
  2 KB; the battery-backed PRG-RAM holds only the `CART` segment (editor buffer, and the two
  compiled program buffers as a cache), which crt0 doesn't clear; at power-on `main.c` keeps an editor
  buffer that is still printable text ended by its 0 (`repl_reset`), else loads example 0. `main.c` stages two
  changed (or, in turn, unchanged) editor rows plus the 2-row status bar each frame, and the NMI
  (`nmi.s`) copies them to the nametable; cursors are sprites. Typing is on the Family
  BASIC or Subor keyboard: `kbd_scan.s` scans the matrix (9 or 13 rows, and tells whether a
  keyboard answers) and `keyboard.c` maps it to editor keys (Family BASIC: JIS shift legends,
  CTR+2 = `@` and CTR+- = `_`; Subor: US legends; F1 compile, F2/STOP/PAUSE play, F3 load, INS
  insert/overwrite, auto-repeat). The keyboards look alike until a key is pressed, so the editor
  asks for RETURN (row 0 on one, row 4 on the other) and keeps the answer, `kbd_layout`, in the
  battery RAM; RETURN held at power-on forgets it. The key tables live in bank 0 (`bank_peek`). The paddles `p0`/`p1` (0-31) come from an
  Arkanoid Vaus on NES port 1/2 (`read_controllers`/`read_vaus` in `nmi.s`; the fire button is
  ignored); a port without one leaves its paddle to the joypad's d-pad (left/right `p0`, up/down
  `p1`). The joypad's A = Esc U, B = Esc P, Select = next example. The controllers are read until
  two reads agree, as DMC fetches can corrupt a read. `audio_driver.s` plays the
  channels on the APU (ch0-1 pulse, ch2 triangle, ch3 noise, ch4 DMC drums); its period table and
  DMC drum samples are generated at build time by `scripts/nes_audio_tables.py`
  (`build/nes/audio_tables.inc`). At boot `detect_region` (`nmi.s`) times a frame to tell NTSC, PAL
  and Dendy apart: `main.c` rescales the period table for the CPU clock and, at 50 Hz, runs 6
  playback ticks every 5 frames. The envelope presets (`env=`) are the 7800's 6502: `envelope.s` holds the events,
  and the driver's `envelope_tick`, called by `main.c` once per playback tick (so their times hold at 50 Hz), steps
  ch0-ch3 into `env_level`; a rest plays `env_note` until its release ends. Driver, samples, envelope events and
  startup live in the fixed `$F000` area; the preset table, from `envelope.c`, is in `RODATA`.
  `example_library.c` is the
  7800 library reflowed to 31 columns. `inputtest.s` is an NROM ROM (ca65/ld65, `nrom.cfg`) that
  shows two NES-port Vaus values and the Family BASIC keyboard matrix. The CHR font is the 7800
  editor font, converted at build time by `scripts/a78_font_to_chr.py`. `make build-nes` writes
  `build/nes/`.
- `056_korobeiniki/`, `tiuna/`, `study/` — older/experimental assembly demos, sample players, and
  scratch work; not part of the main build graph.

### Supporting scripts (`scripts/`)

`scripts/README.md` describes each script. `run_tmt_golden_tests.py`, `run_abc_tests.mjs` (node),
`run_tia_calibrate_tests.mjs` and `run_env_tests.mjs` (node, with `stellerator_node.mjs`) and
`check_pitch_tables.py` (checks
the pitch tables pasted into the audio drivers against `assets/tunings.json`) run as part of the test
targets; `tiamat_compile_pitch_table.py`, `parse_furnace.py` and `spritify.py` are run by hand.
`scripts/tests/` has their unit tests (`make test-scripts`). `scripts/archive/` holds superseded or
one-off tools kept for reference; nothing depends on them.

### Web site / emulator front end

Page sources live in `site/`: `index.html` (landing page), `tiamat78.html` (7800 build in js7800,
with the macro tank), `tools.html` (the Tools page: the ABC translator, then the sample editor), `demos.html` (the 2600 demo ROMs in an embedded Stellerator; `site/js/demos.js`
holds the program list, `?rom=<name>` deep-links; its Record button saves any ROM's raw TIA audio as a WAV, and
Measure runs the calibration ROM fast and checks it, through `site/js/tia-capture.js`, which keeps the private
6502.ts hooks for that in one place, and `site/js/tia-calibrate.js`, the node-testable model), and `downloads.html` (every ROM). The shared look is `site/css/site.css` and
`site/js/theme.js` (six themes, saved in localStorage); the Enkidu page (`<html data-theme-set="enkidu">`) has its
own three instead, Cartridge, Multicart and Manual from the Enkidu design canvas, saved apart: `theme.js` sets their
variables and `data-ek` on `<html>`, on which `site/css/enkidu.css` keys the header (an ENKIDU wordmark per theme),
buttons, bezel and footer, with the two original 8x8 fonts Enkidu Bold and Thin in `site/fonts/`; it has no TIA stripe,
as there is no TIA chip on the NES. `TiamatTheme.enkidu(element)` styles any element that way; `site/js/analytics.js` adds Google Analytics on
dchristianson.github.io only, with the ad consent settings denied, signals off and the query and hash dropped;
the privacy notice in `index.html` (`#privacy`) describes it, so change the two together;
`enkidu.js`, `tiamat78.js` and `demos.js` load their emulators (js7800 and Stellerator are loaded by those scripts,
not by a `<script>` tag);
`site/js/tiamat-abc.js` is the ABC <-> TIAMAT translator (`plans/abc_translator_plan.md`), one dependency-free
script for both the browser and node; the translator section of `tools.html` (with `site/js/translate.js`) is its two-pane page,
whose target (7800, 40 columns, or Enkidu, 32: the width ABC is wrapped to) picks where "Play on ..." hands the
program, under the localStorage key `tiamat7800-import` or `enkidu-import`; that page writes it straight into the
emulated editor buffer, sends Esc U, and asks whether to add it to the macro tank. A song link does the same from a
file: `tiamat78.html?song=<address>` or `enkidu.html?song=<address>` (`&title=` to name it), a TIAMAT program or an ABC
tune (`.abc`, or an `X:`/`K:` header), fetched by `tank.js` and translated by `tiamat-abc.js` (loaded on both pages)
with the translator's defaults at the editor's width; an error from the translator stops it with a toast. The files
in `SITE_EXAMPLES` are served at `examples/`, so `?song=examples/frost_on_the_windowpane.abc` plays the test song.
`make site` copies the page's examples (listed in `SITE_EXAMPLES`) from `test/` into `examples/`. The page
draws staff notation with abcjs (`js/abcjs-basic-min.js`, vendored, MIT), which the ABC tests also use as a
second reader.
The sample editor section of `tools.html` (`site/js/sample-editor.js`, `site/css/sample-editor.css`;
`plans/tia_sample_editor_plan.md`; resynthesis in `site/js/tia-resynth.js`, section 12) loads audio (file, URL or drop; WAV is parsed by `tia-sample.js` at its own rate,
anything else decoded by the browser at 48 kHz), applies a non-destructive edit list, and converts it with
`site/js/tia-sample.js`, the dependency-free converter for the browser and node. It draws the edited source (A), the
conversion as Stellerator would play it (B, level matched) and their difference on one canvas, and plays A or B.
Its records are projects and clips (`site/js/sample-projects.js`, `TiaProjects`, node-testable; plan section 13): a
project is one recording stored once, with its sources (the original, and later parts made from it, each naming its
blob), and a clip is a name, a source, an edit list and settings, so crops of one recording are clips of one project.
They live in IndexedDB `tiamat-samples`, version 2 (`projects`, `clips` indexed by project, `blobs`: `<project>/original`,
`<project>/pcm` and `<project>/<source>/pcm`, `conversions`: the kept ones with their bytes, indexed by clip); version
1's workspaces migrate on open, each to a project and clip with its id. The last clip open is in localStorage
`tiamat-samples-last`; a project exports to and imports from a zip (`project.json`), and a version 1 workspace zip
still imports. Its Separate button splits a clip's edited sound (`site/js/tia-separate.js`, run in `tia-separate-worker.js`) by
harmonic-percussive separation into what holds and what hits, by REPET into what repeats (a loop; a selection
sets the period) and the rest, or by a trained network, SCNet, into the drums and the rest or into four stems (drums, bass, vocals, other;
`site/js/tia-separate-ml.js`, run with onnxruntime-web in `tia-separate-ml-worker.js`; its Overlap setting, Standard, Half
or None, runs each moment through it four, two or one times): new sources of the project with
a clip on each, which add back to the clip. The runtime
and the model are pinned by URL and SHA-256 in `onnx.mk`; `make site` downloads them into `build/downloads/onnx` and
copies them to `js/onnx/` and `models/`. Its Method setting picks sample, resynthesis or mixed (`TiaResynth.mix`: one clip of the project resynthesized on channel 0, in
any style, and another sampled on channel 1, played by `sammix`; its pickers default to the hits and what holds of the clip's latest
separation, and its Balance keeps the parts as loud as in the source, short of clipping the sample). Resynthesis's Style is Match the sound, Drums (low hits on channel 0 as a falling tone, the rest on channel 1 as noise, gated on onsets) or Follow the melody (one waveform on the tune's pitch and loudness, following the strongest, highest, lowest or smoothest voice; its Pitch setting tracks notes by YIN or, for a synth lead that bends, `TiaResynth.leadTrack`): `TiaResynth.resynthesize`, run in a worker (`site/js/tia-resynth-worker.js`, with progress and Cancel; sources over 10 s on request), chooses AUDC, AUDF and AUDV for
both channels a few hundred times a second at most, keeping tonal frames on the pitch YIN tracks and choosing the rest by spectra against a library rendered with the exact tone model,
and the metrics show its spectral distance (`TiaResynth.compare`) instead of an SNR. Its Codec setting picks a key of `TiaSample.CODECS` (4-bit PCM, or 2-bit ADPCM or 1-bit delta, table
codecs of the plan's section 11 at 2 lines a write or slower, one channel). Its Stellerator panel builds the conversion into
the player ROM `TiaSample.playerFor` names (`roms/samplay_NTSC.a26`, or `roms/samcodec_NTSC.a26` for a compressed codec,
`roms/samsynth_NTSC.a26` for resynthesis and `roms/sammix_NTSC.a26` for mixed, copied by `make site`), runs it in Stellerator (loaded on first use) faster than real time
through `tia-capture.js` with the cart type named (`cartridgeType`), checks the capture against B sample for
sample, draws it as trace C, and compares it with the source (`TiaSample.compareToSource`); Listen plays the ROM
looping, and the ROM downloads.
`enkidu.html` boots the Enkidu editor, `enkidu.nes`, in EmulatorJS 4.3.0-pre with the FCEUmm
core. Those files are not in this repo: they are a release of the fork
[DChristianson/libretro-fceumm](https://github.com/DChristianson/libretro-fceumm) (branch `enkidu`: the
Family BASIC and Subor keyboard fixes plus `.github/workflows/emulatorjs.yml`, which builds the cores with pinned
EmulatorJS build scripts, RetroArch and Emscripten). `emulatorjs.mk` pins the release by URL and SHA-256;
`make site` downloads it once into `build/downloads/`, checks the hash, and unpacks it into
`build/site/js/emulatorjs/`. To change the core, tag a new `enkidu-v*` release in the fork and bump the pin.
`site/js/enkidu.js` sets the ports (Vaus 514 on 0 and 1, keyboard on 4: Family BASIC 1283 or Subor 1539;
settings swap port 0 for joypad 1 and pick the keyboard, whose layout the page writes into the editor's
battery RAM at `kbd_layout` from `roms/enkidu.nes.json`). FCEUmm maps PC keys
to the keyboard's keys by position (for Family BASIC, no browser key presses `@`, `_` or GRPH; Backspace
is STOP), so the page catches typing on the player and taps, for each character (`event.key`), the keys
that type it on the chosen keyboard (`FBK`/`CHARS`, `SBK`/`SB_CHARS`); the macro tank types through the
same taps, and flashes and captures through the core's SAVE_RAM view at `repl_storage`. EmulatorJS writes the
battery RAM to IndexedDB only every 5 minutes, and its own `beforeunload` handler empties that copy, so
`enkidu.js` saves every 5 seconds, when hidden and on unload, and keeps the event from reaching EmulatorJS. `?rom=inputtest` boots `inputtest.nes` and `?keyboard=subor` starts with the Subor. Its sliders drive the Vaus
controllers and its buttons the joypad, through `simulateInput`, and it sends synthetic keys.
`site/js/tiamat78.js` drives the 7800 editor with synthetic KeyPortari keystrokes and reads the editor
buffer out of emulated RAM. Both load `site/js/audio-unlock.js` before their own script: it notes every AudioContext
the emulator makes, resumes them on any gesture (js7800 waits for a click or key, which a phone tap on the screen may
not send), asks iOS for playback audio (past the silent switch), and shows a sound button over the screen while one is
suspended. On touch screens `site/js/soft-keys.js` adds a Keyboard button: it focuses a hidden field over the top of the
screen to open the phone's keyboard, sends what it types (its `beforeinput` events) through the page's `pressKeys`, keeps a
strip of Esc, arrows, Update and Play on the keyboard's top edge, and scrolls the screen to the top. `enkidu.js` turns off EmulatorJS's touch joypad and trims its menu bar (`EJS_Buttons`). The two editor pages share their layout in `site/css/emulator.css`: stacked up to 900px, side by side above
(the sidebar 360-480px, or from 1600px 480-860px with the guide in two columns), the screen as big as the height allows
from `--header-h` (set by `theme.js` from where `<main>` starts) and the page's `--below`; `demos.html` does the same in
its own styles, moving the program picker and description to the right column from 1600px. Each page has a GUIDE tab
of patterns and a Keys popup, which `tank.js` wires up (Enkidu's port and keyboard settings are its SETUP tab).
The macro tank is `site/js/tank.js` (styles in `site/css/tank.css`), shared by
both pages: each gives it the buffer's read/write and a key presser, and keeps its own snippets
(`tiamat7800-macro-tank`, `enkidu-macro-tank`); its "Flash to memory" toggle (off by default) writes snippets
straight into the buffer instead of typing them. `make site` copies the pages, `site/css`, `site/js`, the emulators in
`js/`, and the built ROMs (into `roms/`) to a self-contained `build/site/`, and writes
`roms/tiamat.a78.json` (the `repl_storage` address from `tiamat.map` plus the buffer size from
`src/a78/config.mk`) for the capture button. Pages reference ROMs as `./roms/...`, so preview by
serving `build/site/` (e.g. `python3 -m http.server -d build/site`), not the repo root. The `build`
workflow deploys `build/site/` to GitHub Pages on push to `main` (`deploy-pages` job).
