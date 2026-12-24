# ABC translator tests

Tests for the ABC <-> TIAMAT translator in `site/js/tiamat-abc.js`. See `plans/abc_translator_plan.md` for the
design. Run them with `make test-abc`, or directly:

    node scripts/run_abc_tests.mjs --binary build/<host>/tiamat_test [--only GLOB] [--update]

## Layout

| Path | What |
| --- | --- |
| `examples/` | Real tunes. `karri.abc` is a melody contributed by Karri, as given (a fragment with no header). `lantern_street.abc` is an original jig composed by Claude for the ABC translator on the Tools page, which loads it first |
| `spec/` | Our own fragments, one per case, named by the section of the ABC 2.1 standard they test (`4.09a_endings`) or of the plan (`1.4_pickup`) |
| `standard/` | The ABC 2.1 standard's own examples, verbatim (CC BY-NC-SA 3.0, see its `LICENSE.md`) |
| `corpus/oneills/` | Forty O'Neill's Music of Ireland transcriptions (GPLv2 or later, see its `NOTICE.md` and `COPYING`), chosen by `scripts/abc_corpus_coverage.mjs` |
| `<case>.abc` | The input |
| `<case>.opts.json` | Optional: `{"options": {...}}` for `abcToTiamat`, and `{"expect": {...}}` for a check that is not expected to hold: `"fixedPoint": false, "reason": "..."` or `"abcjs": false, "abcjsReason": "..."` |
| `<case>.tmt` | Golden: ABC -> TIAMAT |
| `<case>.rt.abc` | Golden: that TIAMAT back to ABC |
| `<case>.warn` | Golden: the warnings of both directions |
| `tmt2abc/programs.txt` | Programs from `test/tmt/` translated to ABC, with goldens `tmt2abc/<name>.abc` and `.warn` |
| `evaluator_skip.txt` | Programs or sections of `test/tmt/` the JS evaluator does not reproduce, with the reason |

## Checks

For each ABC case:

1. **Goldens:** the `.tmt`, `.rt.abc` and `.warn` files match.
2. **Compiler oracle:** `tiamat_test` compiles and plays the `.tmt` as written (its source grid is
   96 x 32, bigger than the 7800 editor's 40 x 24). Its notes and onsets must match the events the translator derived from the ABC,
   within 1 frame plus 0.5%. The program must fit in 512 bytes, and the translator's size estimate must
   equal the compiler's.
3. **Evaluator:** the translator's own TIAMAT evaluator gives exactly the same events.
4. **Round trip:** the ABC written back from the `.tmt` has exactly the same events as the original.
5. **Fixed point:** that ABC translated to TIAMAT again gives the same program (comments aside).
6. **abcjs:** abcjs (vendored in `js/`) reads the same notes from the ABC, in the same order (the top
   note of a chord). This reading is literal: repeats and endings played, the pickup where it is
   written, grace notes and ornaments left out, drums not compared. It guards against the parser and
   the emitter sharing a misreading of the standard.

For each `tmt2abc` program: the goldens, the ABC translated back gives the events the program plays, and
abcjs reads the same notes from that ABC.
The ABC covers the program's period, playing it until its alternators are back on their first choice.

Every program and section of `test/tmt/` is also run through the evaluator and compared with the playback
log in its golden in `test/golden/`.

Events are compared after the options are applied: a chord played as an arpeggio is compared as the
arpeggio, and dropped grace notes are not there. Adjacent rests merge, and trailing rests are ignored.

## Adding a case

Write `spec/<section>_<name>.abc` (and an `.opts.json` if it needs options), run the tests with
`--only 'spec/<section>_<name>' --update`, and read the new goldens before committing them.

## Adding corpus tunes

`scripts/abc_corpus_coverage.mjs` reads candidate ABC files, keeps the tunes that translate without an
error into a program the tests can compile, and picks tunes until every feature it detects is covered.
It prints the choice and the feature counts; with `--out` it writes the tunes. The O'Neill's set was made
with `--per 3 --pick 40` from the project's block files (see `corpus/oneills/NOTICE.md`). Fetching the
candidates is done by hand, once; the build never downloads anything.
