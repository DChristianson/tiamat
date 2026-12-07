# ABC translator tests

Tests for the ABC <-> TIAMAT translator in `site/js/tiamat-abc.js`. See `abc_translator_plan.md` for the
design. Run them with `make test-abc`, or directly:

    node scripts/run_abc_tests.mjs --binary build/<host>/tiamat_test [--only GLOB] [--update]

## Layout

| Path | What |
| --- | --- |
| `examples/` | Real tunes. `karri.abc` is a melody contributed by Karri, as given (a fragment with no header) |
| `spec/` | Our own fragments, one per case, named by the section of the ABC 2.1 standard they test (`4.09a_endings`) or of the plan (`1.4_pickup`) |
| `<case>.abc` | The input |
| `<case>.opts.json` | Optional: `{"options": {...}}` for `abcToTiamat`, and `{"expect": {"fixedPoint": false, "reason": "..."}}` for a check that is not expected to hold |
| `<case>.tmt` | Golden: ABC -> TIAMAT |
| `<case>.rt.abc` | Golden: that TIAMAT back to ABC |
| `<case>.warn` | Golden: the warnings of both directions |
| `tmt2abc/programs.txt` | Programs from `test/tmt/` translated to ABC, with goldens `tmt2abc/<name>.abc` and `.warn` |
| `evaluator_skip.txt` | Programs or sections of `test/tmt/` the JS evaluator does not reproduce, with the reason |

## Checks

For each ABC case:

1. **Goldens:** the `.tmt`, `.rt.abc` and `.warn` files match.
2. **Compiler oracle:** `tiamat_test` compiles and plays the `.tmt` as written (its source grid is
   96 x 31, bigger than the 7800 editor's 40 x 24). Its notes and onsets must match the events the translator derived from the ABC,
   within 1 frame plus 0.5%. The program must fit in 512 bytes, and the translator's size estimate must
   equal the compiler's.
3. **Evaluator:** the translator's own TIAMAT evaluator gives exactly the same events.
4. **Round trip:** the ABC written back from the `.tmt` has exactly the same events as the original.
5. **Fixed point:** that ABC translated to TIAMAT again gives the same program (comments aside).

For each `tmt2abc` program: the goldens, and the ABC translated back gives the events the program plays.
The ABC covers the program's period, playing it until its alternators are back on their first choice.

Every program and section of `test/tmt/` is also run through the evaluator and compared with the playback
log in its golden in `test/golden/`.

Events are compared after the options are applied: a chord played as an arpeggio is compared as the
arpeggio, and dropped grace notes are not there. Adjacent rests merge, and trailing rests are ignored.

## Adding a case

Write `spec/<section>_<name>.abc` (and an `.opts.json` if it needs options), run the tests with
`--only 'spec/<section>_<name>' --update`, and read the new goldens before committing them.
