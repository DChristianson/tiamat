# scripts

Standalone tools: Python 3.10+, and node for the ABC translator tests. Run everything from the repo root.

| Script | Purpose | Run by | Tests |
| --- | --- | --- | --- |
| [run_tmt_golden_tests.py](#run_tmt_golden_testspy) | Golden regression runner | `make test-golden`, CI | Yes |
| [run_abc_tests.mjs](#run_abc_testsmjs) | ABC translator tests | `make test-abc`, CI | Is a test |
| [run_tia_calibrate_tests.mjs](#run_tia_calibrate_testsmjs) | TIA calibration ROM against its model | `make test-tia`, CI | Is a test |
| [run_env_tests.mjs](#run_env_testsmjs) | The 6502 envelope events and step against the C, in Stellerator | `make test-env`, CI | Is a test |
| [run_tia_sample_tests.mjs](#run_tia_sample_testsmjs) | TIA sample converter against goldens; its player in Stellerator | `make test-tia-sample`, CI | Is a test |
| [stellerator_node.mjs](#stellerator_nodemjs) | Runs a 2600 ROM headless in Stellerator, captures its audio | The TIA tests | Through them |
| [abc_corpus_coverage.mjs](#abc_corpus_coveragemjs) | Chooses ABC test tunes for feature coverage | By hand | None |
| [check_pitch_tables.py](#check_pitch_tablespy) | Check the drivers' pitch tables | `make test-scripts`, CI | Yes |
| [tiamat_compile_pitch_table.py](#tiamat_compile_pitch_tablepy) | Generate pitch tables | Hand | Yes |
| [nes_audio_tables.py](#nes_audio_tablespy) | NES period table and DMC drums | `make build-nes` | Yes |
| [parse_furnace.py](#parse_furnacepy) | Furnace text export to TIAMAT | Hand | None: finish it first |
| [spritify.py](#spritifypy) | Sprite/font art to assembly | Hand | None: needs a fixture test |
| [archive/](#archive) | Superseded or one-off tools | Nothing | None needed |

`make test-scripts` runs `scripts/tests/` and the pitch table check. `make test-golden` includes it.

## run_tmt_golden_tests.py

Runs `tiamat_test` on each `.tmt` file, or on each `; TEST:` section of one, writes the output to
`test/output/` and compares it to `test/golden/`. Mismatches get a section diff plus note-sequence
and frame-timing analysis. Exits 0 if nothing failed, 1 on failures, 2 on bad arguments. Standard
library only.

    make test-golden
    python3 scripts/run_tmt_golden_tests.py --only 'test_01*'
    python3 scripts/run_tmt_golden_tests.py --only 'test_01*' --update   # then review the diff

A test fails if the output differs, the golden is missing, `tiamat_test` exits unexpectedly, or it
takes more than `--timeout` seconds. A section may have an `EXPECT` line directly after its `TEST`
line. It is not passed to the compiler:

    ; TEST: unopened cycle
    ; EXPECT: error - > with nothing open

| EXPECT | Meaning | Result |
| --- | --- | --- |
| `error` | Must fail to compile, with the golden output | PASS |
| `unimplemented` | Fails to compile today, but should work one day | XFAIL, counted separately |
| `pending` | No golden yet | SKIP |

If an `error` or `unimplemented` section compiles, or a `pending` one has a golden, the test fails, so
the line has to be removed.

Known limits: golden names include the section number, so inserting a section renames every later
golden in the file; and unused goldens are only a warning.

## run_abc_tests.mjs

Tests the ABC <-> TIAMAT translator, `site/js/tiamat-abc.js`, with node and no packages. It compares
translations with the goldens in `test/abc/`, plays every translated program with `tiamat_test` and
compares the notes and onsets with what the translator meant, checks round trips both ways, and checks
the translator's TIAMAT evaluator against the playback log in each `test/golden/` file.
`test/abc/README.md` describes the layout and the checks.

    make test-abc
    node scripts/run_abc_tests.mjs --binary build/darwin_arm64/tiamat_test --only 'spec/4.09*'
    node scripts/run_abc_tests.mjs --binary build/darwin_arm64/tiamat_test --only 'spec/4.09*' --update

`--only GLOB` matches test names such as `spec/4.09a_endings`, `tmt2abc/example_00_korobeiniki` or
`evaluator/test_01_alternator__000_multiply_with_alternator_in_subcycle` (`*` is the only wildcard).
`--update` rewrites the text goldens of failing cases; the other checks still have to pass.

## run_tia_calibrate_tests.mjs

Tests the calibration ROM for the TIA sample editor (`src/a26_demos/calibrate.s`) and its model and
analysis, `site/js/tia-calibrate.js`. It reads the stream out of the ROM, checks the analysis on synthetic
captures (other sample points, a linear mix, one bad sample, a short capture), then runs the ROM in
Stellerator with `stellerator_node.mjs` on both CPU models and requires the capture to match the model
exactly, with Stellerator's sample points (writes on cycles 11 and 48 or earlier are heard). `--wav` saves
the capture as a 32-bit float WAV.

    make test-tia
    node scripts/run_tia_calibrate_tests.mjs --rom build/a26_demos/calibrate_NTSC.a26 --wav /tmp/calibrate.wav

## run_env_tests.mjs

Tests the 7800's 6502 envelope, the events (`src/a78/envelope_event.inc`: note, rest, cut) and the step
(`src/a78/envelope_step.inc`), against the C. `make test-env` has the host `envelope_test --envtest build/envtest`
write a script of events (a rest at every frame of every preset's attack, then random notes, rests and cuts, with
test rows 14 and 15 in the table) with a hash of the C state after each, and the levels the C gives, builds
`src/a26_demos/envtest.s` around the script, and runs this. The ROM runs the events on channel 1 and plays 15 from
any event whose state differs from the C's, so a state the levels don't show yet still fails.
It plays the ROM in Stellerator with `stellerator_node.mjs` on both CPU models, reads one level a frame out of
the audio (the ROM plays each level as a constant on channel 0, after a ladder of the levels 1-15 that gives
the frame's length and each level's sample value), and requires every frame to match.

    make test-env
    node scripts/run_env_tests.mjs --rom build/envtest/envtest.a26 --levels build/envtest/levels.json

## run_tia_sample_tests.mjs

Tests the sample editor's converter, `site/js/tia-sample.js`. Property checks cover:

- WAV reading (8, 16, 24-bit, float, u-law, A-law, an extra chunk) and writing;
- the resampler's DC, passband and stopband, and the aliasing it gives when the filter is off;
- packing, and the level tables against the calibration model's;
- quantization and error feedback;
- every edit;
- the render model.

Then synthetic sources (sine, chirp, seeded noise, made in the script, so no audio files are kept) are
converted with different params and compared with `test/tia_sample/<case>.json`: the metrics, and a hash
and the first bytes of the data. `--only GLOB` and `--update` work as in the other runners. Check that a
regenerated golden's metrics explain the change, and bump `TiaSample.VERSION` when the bytes change.

Last, the round trip. It builds conversions into the player ROMs (`--player`, default
`build/a26_demos/samplay_NTSC.a26`, and for the compressed codecs `--codec-player`, default
`build/a26_demos/samcodec_NTSC.a26`, and for resynthesis `--synth-player`, default
`build/a26_demos/samsynth_NTSC.a26`, with its kernels KS and KF, finer pitch, and for the mixed method `--mix-player`, default
`build/a26_demos/sammix_NTSC.a26`, kernel KM) and runs them in Stellerator with `stellerator_node.mjs`. Every kernel,
codec, cart (4K, F8, F6 across all its banks), PAL, the instruction-level CPU and looping must play exactly
what `render()` predicts. That covers two writes a line (K2N), 2-bit ADPCM (KC2) and 1-bit delta (KC1) as
well. Before that, the codec checks include each encoder against every path of a short target.

The stress runs set the frame to 1-3 pairs of lines, so the frame's slow path meets the player's other slow
paths on one line. A line that runs past its 76 cycles shifts everything after it, and the comparison fails.
They fail when a single cycle is added to K2N's worst line, which ends at cycle 73, the most allowed, or 3
to KC2's decoding line.

The separation checks (`site/js/tia-separate.js`) split a held tone with clicks into the tone and the clicks
(HPSS) and a drum loop from a tune over it (REPET, which also finds the loop's period), whose parts add back to
the mix, and run its worker; and run the model's harness (`site/js/tia-separate-ml.js`) with stand-in networks,
through one segment, two and the reflected ends, and at another rate.

The projects checks (`site/js/sample-projects.js`) migrate version 1 workspaces and read a project's zip
metadata both ways, a version 1 workspace's too.

The resynthesis checks (`site/js/tia-resynth.js`) find a square wave's own setting and white noise's mode,
and make fewer tone changes when they cost more; two goldens keep its output. Its pitch tracker reads steady
tones within a cent and noise as aperiodic, a sawtooth scale plays every note on its pitch with one setting
a note (within 8 cents at the median with finer pitch), a chord's common period isn't taken for a pitch, and a
melody's volume follows its loudness. The melody style holds an organ-like tune in one octave, plays a
half-second octave leap, follows loudness, follows the tune or the bass of two parts by its Voice setting (and, Smoothest, a tune that dips below a held note), and plays in Stellerator as modeled (`resynth_melody_organ` keeps
its output). The page's worker,
`site/js/tia-resynth-worker.js`, runs in a `vm` context and must give the same bytes, with progress first. The synth player plays random
register updates in every AUDC mode, and a resynthesized tune, which checks `ToneChannel`, the model
of the tone generator, against Stellerator's.

Without a ROM built, its round trips are skipped with a warning; `make test-tia-sample` builds all three.

    make test-tia-sample
    node scripts/run_tia_sample_tests.mjs --only 'golden: sine*' --update
    node scripts/run_tia_sample_tests.mjs --only 'stellerator: *'

## stellerator_node.mjs

A module, not a command: `captureAudio({ rom, samples, tvMode, cpu })` loads `js/stellerator.js`, the
vendored 6502.ts emulation worker, into a node `vm` context that stands in for a web worker, drives it with
the worker's RPC messages (worker-rpc's protocol; names from 6502.ts's `worker/messages.ts`), turns the rate
limit off and collects the raw PCM frames, as the page gets them from `getPCMChannel()`. The config is the
one `Stellerator.run()` builds. `cartridgeType` (6502.ts's name, such as `bankswitch_8k_F8`) skips its detection.
About 0.3 s for 2 s of audio.

## check_pitch_tables.py

Compares the 84 pitched notes (C_1 to B_7) of the three `TIUNA` tables in the 7800, 2600 demo and
2600 ELF drivers with `assets/tunings.json`. It also checks the 7800 pitch bend deltas.
Percussion entries are written by hand and not checked.
Standard library only.

## nes_audio_tables.py

Writes the Enkidu audio driver's tables as a ca65 include (`build/nes/audio_tables.inc`, made by
`src/nes/Makefile`): the NTSC period table for notes C1-B7 (A4 = 440 Hz, equal temperament; the
ROM rescales it for PAL and Dendy at boot), and five DMC drum samples synthesized and
delta-encoded here, each 64-byte aligned and 16n + 1 bytes long. Deterministic, standard library
only, so the build needs nothing beyond python3. The DMC can't follow bright noise, so the cymbals
come out much quieter than the kick and snare.

    python3 scripts/nes_audio_tables.py build/nes/audio_tables.inc

## tiamat_compile_pitch_table.py

Converts `assets/tunings.json` (tables `TIUNA`, `NOSD`, `OPT`) to note constants and
`AUDCX`/`AUDFX`/`FRAQ` byte tables (and `DELTALO`/`DELTAHI` for 7800 pitch bend) for the assembly drivers. Prints to stdout, for pasting.
Standard library only.

    python3 scripts/tiamat_compile_pitch_table.py assets/tunings.json \
        --pitch-table TIUNA --from-note 12 --to-note 95 --format ca65

`--format` is `dasm` (`byte`, the default) or `ca65` (`.byte`). Without `--pitch-table` it prints
every table.

## parse_furnace.py

Reads a Furnace text export on stdin and prints TIAMAT sequences, one per bar. Standard library only.

    python3 scripts/parse_furnace.py < assets/tia_entertainer.txt

Furnace import is on the TODO list and this is a working start: `example_02_entertainer.tmt` says it
was extracted from Furnace. The sample input is not checked in. To finish:

- Decodes both channels but prints only channel 0.
- Prints the section and song names before the music, so the output is not a valid program.
- Assumes 16 rows per order (`IndexError` on shorter ones) and groups rows in fixed pairs.
- Drops rows that have an effect.
- A held note and a repeated note become the same thing.

Then test that a small export converts and compiles.

## spritify.py

Converts Aseprite art to sprite or font data: `asm`, `a78`, `bas`, `url` (data-URI JSON) or `png`.
Needs Pillow and the `aseprite` command on PATH, and writes intermediate PNGs to an existing `data/`.

    python3 scripts/spritify.py --format a78 --tile_x 8 --tile_y 8 \
        --symfile assets/font8x8.symfile assets/font8x8.aseprite

The fonts in `src/` look like its output, but the options used to make them are not recorded, so
whether they can be reproduced is unknown.

- The "tile dimensions" messages go to stdout, mixed into the generated source.
- `--reverse`, `--mirror` and `--debug` use `type=bool`, so `--reverse False` turns reverse on.
- The symbol file must have one line per tile, or it fails with `IndexError`.
- `is_black` ignores blue, and treats opaque black as not black, on the RGBA paths.
- `--bits 8` always takes the multi-sprite path, so `emit_varsprite8` cannot be reached from the
  command line.

Next: record the command for each font, drop the unreachable code, and add a small PNG fixture test.

## archive

Kept for reference, not maintained, and nothing depends on them.

- `compile_tiamat.py`: the Python prototype that `src/c/tiamat.c` was ported from. It lacks note
  arithmetic, channels and settings. Not a reference for current behavior.
- `cycle_count.py`: annotates 6502 source with cycle counts. It silently skips some instructions and
  ignores taken branches and page crossings, so totals can be too low.
- `parse_tiuna_export.py`: prints the commands in a TIunA song's `.text x"..."` data.
- `parse_tunings.py`: text tuning guide to byte tables, not used by the drivers.

## abc_corpus_coverage.mjs

Chooses a small ABC test corpus from a larger set of tunes. It translates every tune with
`site/js/tiamat-abc.js`, keeps those that compile within the cartridge's limits (512 bytes, and 32 rows
for `tiamat_test`), finds the features each uses (meter, rhythm, mode, broken rhythm, triplets, grace
notes, endings, pickups, ...) and picks tunes greedily until each feature is covered `--per` times,
one transcription per tune number.

    node scripts/abc_corpus_coverage.mjs --per 3 --pick 40 --out test/abc/corpus/oneills F/*.abc

Without `--out` it only prints the choice and the feature counts.
