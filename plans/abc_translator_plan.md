# ABC ⇄ TIAMAT translator: plan

Status: phases 1–3 implemented (2026-12-06) in `site/js/tiamat-abc.js`, tested by
`scripts/run_abc_tests.mjs` (`make test-abc`). Phases 4–6 implemented (2026-12-07): the page
(`site/translate.html`, since renamed `site/tools.html`, the Tools page, where the translator is the one section; `site/js/translate.js`), the O'Neill's corpus and the standard's examples
(`test/abc/corpus/oneills/`, `test/abc/standard/`), and abcjs for the staff preview and as a test
oracle. The language proposals in §6 are not being pursued (D8). §10 lists what the implementation
changed or left out.

This plan covers three pieces:

1. A JavaScript library that converts ABC notation to TIAMAT and TIAMAT to ABC.
2. A test suite. It has spec tests organized by section 4 of the ABC standard, plus a corpus of real,
   redistributable ABC tunes that are run through both directions.
3. A new site page: a two-pane translator with ABC on one side and TIAMAT on the other.

The standard is [ABC v2.1](https://abcnotation.com/wiki/abc:standard:v2.1). §3 and §4 below refer to its
sections. Claims marked *(verified)* were checked against the host build
(`build/darwin_arm64/tiamat_test`) while writing this plan.

---

## 0. Decisions (settled 2026-12-06)

| # | Decision | Settled |
| --- | --- | --- |
| D0 | Licensing | The translator library is MIT, like the rest of TIAMAT. Test data keeps its own license and is listed in `THIRD_PARTY.md`, the way the emulators and `vcsLib.h` already are. |
| D1 | The standard's own examples (CC BY-NC-SA 3.0) | Include them verbatim in `test/abc/standard/`, with a LICENSE file in that folder and an entry in `THIRD_PARTY.md`. Their goldens carry the same license. §5 adds our own fragments for cases the examples do not cover. |
| D2 | Corpus | **O'Neill's Project transcriptions only** (GPLv2-or-later, public-domain music). **TheSession and Nottingham are left out.** |
| D3 | ABC parser | Our own parser in the library. **abcjs (MIT) is vendored** into `js/`, with its license file, for the staff preview and as a test oracle. |
| D4 | Node | **Declared** in `tools.mk`, `local.mk.example`, CLAUDE.md, and CI (`actions/setup-node`, pinned). |
| D5 | Tempo | **Add a `tempo=` setting to the compiler** that scales `BASE_CPS` (§1.4). Done: it shares `ra`'s code, 0x70 (§10). |
| D6 | Chords | **Emulate an arpeggio by default** (`chords: 'arp'`, §4.17). |
| D7 | Drums | The percussion mapping in §4.6 is accepted. |
| D8 | Other language changes | **None for now.** Arpeggio stacks, glide, hold/legato, extra modes, flat spelling and the alternator stretch fix stay proposals (§6). |

---

## 1. Core model: how ABC time and pitch become TIAMAT

TIAMAT has no note lengths. A top-level step lasts 60 frames, and a `[...]` cycle divides its parent's
time among its children by weight (`@n`, default 1). The translator is built on one convention:

> **One ABC bar = one top-level cycle. A note's length becomes its `@` weight inside that cycle.**

### 1.1 Durations

- Each bar is converted to rational durations. The emitter picks a unit (the gcd of the bar's
  durations), and each note's weight is its duration divided by that unit. Weights of 1 are omitted.
  For example, `A3 B C2 D2` in 4/4 with `L:1/8` becomes `[a4@3 b4 c5@2 d5@2]`.
- **Dotted notes** need no syntax of their own, because a dot is just a 3:2 ratio. A dotted note's
  weight is 3 against its unit, a double dot is 7 against 4, and a triple dot is 15 against 8.
  In 4/4 with `L:1/8`:
  - `A3 B C2 D2` is a dotted quarter, eighth, quarter, quarter. Beat-grouped by half bar, it is
    `[[a4@3 b4] [c5 d5]]`.
  - `A>B` (broken rhythm) gives the same weights, `[a4@3 b4]`.
  - In 3/4, `A3 B C2` becomes `[a4@3 b4 c5@2]`.
  - In 6/8 the dotted quarter is the beat, so `A3 B3` is just `[a4 b4]`.
  - A dotted half and a quarter in 4/4 is `[a4@3 b4]`.

  The 15 limit only bites when the unit is small against the bar. A triple-dotted half plus a
  sixteenth (`A15 B` with `L:1/16`) still fits. A dotted note crossing a beat boundary just stops
  beat grouping at that level, and the emitter groups at the next level up (the half bar above).
- **Beat grouping** (the preferred, readable form): when every beat boundary falls on a note boundary,
  each beat becomes a sub-cycle. In 6/8, `GAB c2d` becomes `[[g4 a4 b4] [c5@2 d5]]`. This matches the
  style of the existing examples (Korobeiniki).
- **Weights above 15 do not compile.** If a bar needs a weight above 15, the emitter merges runs of short
  notes into sub-cycles until every weight fits. For example, `A15 A/2 A/2` with `L:1/16` becomes
  `[a4@15 [a4 a4]]`. The nesting limit is 8 levels.
- **Tuplets** become a sub-cycle whose children are weighted by their written lengths and whose outer
  weight is the real duration. `(3abc d2` becomes `[[a5 b5 c5] d5]`. TIAMAT expresses these exactly.
- Timing is fixed point (Q8.8 speeds, 1/32-frame accumulator). Dyadic weights are exact. `@15` drifted
  4 frames over 900 *(verified)*, and other odd weights have errors of about 0.5% or less. Tests allow
  a tolerance for this (§7.3).

### 1.2 Pitch

| ABC | TIAMAT | |
| --- | --- | --- |
| `C` | `c4` | middle C |
| `c` | `c5` | |
| `C,` / `c'` | `c3` / `c6` | |
| `C,,,` … `b''` | `c1` … `b7` | the whole TIAMAT range |
| `^F` / `_B` / `=B` | `f#4` / `a#4` / `b4` | A flat is one semitone down, so `_B` is written `a#4`, the same pitch. In a flat key it is also the same scale step: with `key=f`, `a#4+1` is c5 and `a#4-1` is a4 *(verified)* |
| `_C` / `^B` / `^^C` / `__D` | `b3` / `c5` / `d4` / `c4` | enharmonics resolved, crossing the octave where needed |

- The key signature (`K:`), any modified-key accidentals, and **bar-scoped accidental propagation** are
  applied while parsing. Propagation follows the default of `%%propagate-accidentals pitch` (§11.3 of the
  standard): an accidental holds for the same pitch in the same octave until the end of the bar.
- The emitter always writes the octave, so `c4` and not `c`.
- A note outside c1–b7 makes the emitter shift the whole voice by octaves and warn. If that is
  impossible, the note becomes a rest with a warning.
- From TIAMAT to ABC, accidentals are spelled for the key: flats in flat keys, sharps otherwise. The
  emitter models propagation, so it only writes accidentals that are needed and writes `=` to cancel.

### 1.3 Structure: repeats, endings, parts *(all verified)*

| ABC | TIAMAT |
| --- | --- |
| A one-bar repeat `\|: X :\|` | `[X]!2` |
| A k-bar repeat (k ≤ 15) | `[[b1] [b2] … [bk]]@k!2` |
| `\|: body \|1 e1 :\|2 e2 \|]`, one-bar endings | `[[body…] <[e1] [e2]>]@k!2` |
| m-bar endings of equal length | `[[body…] <[e1…] [e2…]>@m]@k!2` (the `@m` goes on the alternator) |
| A 16-bar repeat (beyond the 15 limit) | `<[first 8 bars] [last 8 bars]>@8!4` |
| Variant endings `[1,3` / `[2,4` with `P:A4` | `<[e13] [e24]>` in a `!4` group; `[1-3` / `[4` becomes `<E E E F>` |
| `P:` play order, `D.C.`, `D.S.`, `fine`, `coda` | Unrolled. TIAMAT has no named patterns, so parts are duplicated as text |

Pitfalls found while checking these:

- `@` placed **inside** alternator choices (`<[d e]@2 [f g]@2>`) mis-times the surrounding cycle: 271
  frames instead of 180. Always put the stretch on the alternator.
- An alternator gives every choice the same time, so **endings of unequal length are unrolled**.

Alternators keep their state as the program loops. A `!n` group reaches its alternator exactly n times,
so the alternator is back on its first choice when the program loops.

### 1.4 Tempo

Today TIAMAT has no tempo setting, and a top-level step is always 60 frames (`BASE_CPS`).

**Decided (D5): a `tempo=` setting.** It scales `BASE_CPS`, so one step is one bar at the tune's real
tempo. The details below are a starting proposal for the compiler change:

- **Values:** settings take 0–15, so `tempo=8` is the default (60 frames per step), matching `bend` and
  `freq`, where 8 means no change. The step lasts `60·8/n` frames: `tempo=4` gives 120 frames,
  `tempo=12` gives 40, and `tempo=15` gives 32. If that is too coarse, the encoding can be revisited
  (for example a table of musical tempos), and nothing else in this plan depends on it.
- **Scope:** global, not per channel. Both channels must share one clock to stay in sync. It lasts
  until changed, like `key` and `scale`.
- **Implementation:** the player's timer increment (`speed_increment`, `0x78000 / speed`) gets a
  multiplier. It needs a golden test in `test/tmt/` and an entry in `settings.md` and `reference.md`.
- **Translator:** `Q:` → the nearest `tempo=`. The leftover error is corrected with the bar grouping
  below, when the option is on. Going the other way, `tempo=` → `Q:`, exact.

Until `tempo=` lands, the translator uses step = bar:

- **Default: step = bar.** Every bar lasts one second. `Q:` is written as a comment. A jig in 6/8 at
  `Q:3/8=120` comes out exact. A reel at `Q:1/2=100` comes out 17% fast.
- **Option: match `Q:`.** The emitter computes seconds per bar `s` and approximates it as `a/g` with
  a, g ≤ 15. It then groups g bars into one cycle stretched by a. For example, `M:4/4 Q:1/4=120` gives
  `[bar]@2`, and three bars in two seconds gives `[[b1] [b2] [b3]]@2`. If `s` is within ±10% of 1, the
  emitter keeps step = bar.
- **Bars of other lengths** (pickups, meter changes such as `[M:9/8]`, and partial bars at repeat
  boundaries) are weighted by their real length inside a group whose total is a whole number of steps.
  For example, `[[g4 a4]@2 [bar1]@6 … [partial]@4]@8`. A pickup at the very start that cannot complete
  a group is padded with a leading rest, with a warning.

### 1.5 Size budgets

Real tunes push against two limits:

| Limit | Value | Consequence |
| --- | --- | --- |
| Compiled program | 512 bytes | 8 bars × 2 channels (Korobeiniki) is already 359 bytes *(verified)*. An AABB reel needs repeat compression, and an unrolled `P:ABAC` may not fit. |
| 7800 editor | 40 columns × 24 rows (960 characters) | The emitter wraps lines at 40 columns, and comments cost space. The page offers "strip comments for cartridge". |

The library estimates the compiled size in JS. The test harness checks that estimate against the real
compiler (`ERROR_PROGRAM_TOO_LARGE`).

---

## 2. Library design

Everything is one plain script, `site/js/tiamat-abc.js`. It uses an IIFE that exposes `TiamatAbc` in
the browser and `module.exports` in node, with no bundler, matching the rest of `site/js/`.

```
ABC text ──abc parser──▶ ABC AST ──expander──▶ Score IR ◀──evaluator── TIAMAT AST ◀──tiamat parser── TIAMAT text
                                                 │  ▲
                                   tiamat emitter│  │abc emitter
                                                 ▼  │
                                          TIAMAT text / ABC text
```

The **Score IR** is the pivot. It holds voices (at most two become channels). Each voice holds sections
(with repeat counts and endings), sections hold bars, and bars hold events. Every event carries:

- a rational duration
- its pitch: a semitone from 1 to 84, a rest, or a drum
- its decorations
- the source position of the ABC or TIAMAT it came from

Both directions run through the IR, and the tests compare IR event lists (§7.3).

Public API:

```js
TiamatAbc.listTunes(abcText, opts)           // → [{x, title, line}]: a file can hold many tunes
TiamatAbc.abcToTiamat(abcText, opts)         // → {tiamat, warnings, stats: {bytes, chars, rows}}
TiamatAbc.tiamatToAbc(tiamatText, opts)      // → {abc, warnings}
// opts: {tune, tempo: 'setting'|'bar'|'match', chords: 'arp'|'top'|'split', chordSymbols: 'drop'|'bass',
//        ornaments: 'drop'|'expand', graces: 'drop'|'steal', repeats: 'compress'|'unroll',
//        comments: 'keep'|'ascii'|'strip', seed,
//        strict: false|true}  // strict: every blank line ends a tune; otherwise one is skipped,
//                             // with an info warning, when more of the same tune follows it
```

Each warning is `{severity: 'info'|'approx'|'dropped'|'error', message, src: {line, col}, field}`.

The TIAMAT side needs an **evaluator** that mirrors the compiler and player: cycles, `*` `!` `@` `?`,
alternators, settings scope, and a JS port of the scale arithmetic in `scales.c`. That is the only way
to resolve `n`, `ch0`, numbers and arithmetic to concrete notes. Golden tests keep it honest
by comparing it against `tiamat_test` (§7.3).

---

## 3. Section 3, information fields

There are three columns per field:

- **ABC → TIAMAT** says what the translator does with the field.
- **TIAMAT → ABC** says how the field is written back.
- **Round trip** says whether the field survives ABC → TIAMAT → ABC.

**Metadata convention.** A field with no playback meaning becomes a comment that starts with its field
letter, for example `; C:Trad.`. The ABC emitter turns such comments back into fields, so metadata round
trips exactly. Comments on the cartridge are ASCII. The `ascii` comment option transliterates non-ASCII
text (é → e). The original text is kept in the round trip only while the comment stays unmodified.

| § | Field | ABC → TIAMAT | TIAMAT → ABC | Round trip |
| --- | --- | --- | --- | --- |
| 3.1.1 | `X:` reference number | `; X:n`. A multi-tune file shows a tune picker, and each tune is one program | Written from the comment, else `X:1` | yes |
| 3.1.2 | `T:` title (header) | The first comment line, `; T:Title` (the examples use `; Title`) | Taken from the `T:` comment, else the first comment line, else `Untitled` | yes |
| 3.1.2 | `T:` in the body (section title) | A comment before that section's first bar | Written as a body `T:` | yes |
| 3.1.3 | `C:` composer | `; C:` | `C:` | yes |
| 3.1.4 | `O:` origin | `; O:` | `O:` | yes |
| 3.1.5 | `A:` area (deprecated) | `; A:` | `A:` | yes |
| 3.1.6 | `M:` meter | **Consumed.** It sets bar length and beat grouping (§1.1), and `; M:` is kept. `C` = 4/4, `C\|` = 2/2. `M:none`: bars are taken from bar lines, or the whole line is one cycle | **Inferred** from the most common top-level division: 4 → 4/4, 3 → 3/4, 6 → 6/8 (when grouped 3+3), 2 → 2/4. The comment wins if it is still consistent | yes |
| 3.1.6 | `M:` mid-tune / inline `[M:9/8]` | Bar weighting (§1.4) | `[M:…]` at the bar where the division changes | yes (events) |
| 3.1.6 | complex meter `M:(2+3+2)/8` | Beat grouping 2+3+2, kept in a comment | Restored from the comment | yes |
| 3.1.7 | `L:` unit length | **Consumed** by the parser, including the default rule from `M:`. `; L:` is kept | Chosen as the most common duration, else `1/8` | events, not text |
| 3.1.8 | `Q:` tempo | `tempo=` once it exists (D5), else step = bar or match tempo (§1.4). `; Q:` is kept. Text such as `"Allegro"` goes in the comment only | `Q:<bar length>=60` (exact for step = bar), or restored from the comment | **approx.** under match tempo |
| 3.1.9 | `P:` parts, header play order | Unrolled into play order (§1.3). `; P:ABAC` is kept | Not reconstructed: TIAMAT text has no part names, so the output is linear with repeats | **no** (events yes) |
| 3.1.9 | `P:` in the body (part label) | A comment before the part | Restored only from comments | partial |
| 3.1.10 | `Z:` transcription | `; Z:` | `Z:` | yes |
| 3.1.11 | `N:` notes | `; N:`, inline or in the body at that point | `N:` | yes |
| 3.1.12 | `G:` group | `; G:` | `G:` | yes |
| 3.1.13 | `H:` history (+ `+:`) | One `; H:` comment line per source line | `H:` + `+:` | yes |
| 3.1.14 | `K:` key, the modes major/ionian, minor/aeolian, dorian, phrygian | Applied to pitches. Also emits `key=<tonic> scale=0/1/2/3`, which documents the key and makes numbered steps usable | `key=` + `scale=` → `K:`. With no key setting, the key is inferred from pitch content (fewest accidentals) | yes |
| 3.1.14 | `K:` lydian, mixolydian, locrian | Applied to pitches. **Gap:** no TIAMAT scale matches. Emits `key=<tonic>` and `; K:G Mix` | Restored from the comment | yes, via comment |
| 3.1.14 | `K:none`, empty `K:`, `K:HP`, `K:Hp` | No signature, or the bagpipe accidentals. `; K:` | `scale=4` (chromatic) → `K:none` + comment | yes, via comment |
| 3.1.14 | Modified keys `K:D Phr ^f`, `K:D exp _b _e ^f` | Applied to pitches, `; K:` | From the comment | yes, via comment |
| 3.1.14 | `K:` clef / transpose / octave | See §4.6 | | |
| 3.1.14 | `key=f#6` (octave part) and `scale=5` (BASIC) | n/a | **Gap:** ABC has no equivalent. `K:F#` / `K:C` + `% tiamat: key=f#6` | yes, via comment |
| 3.1.15 | `R:` rhythm | `; R:` (could later suggest a tempo, e.g. reel) | `R:` | yes |
| 3.1.16 | `B:` `D:` `F:` `S:` | `; B:` etc. | the same fields | yes |
| 3.1.17 | `I:` instruction, `%%` directives | `; I:…`. `abc-charset` drives decoding. `abc-include` is ignored with a warning (the page has no file system). `linebreak` and `decoration` change how the parser reads the tune | `I:abc-creator tiamat-abc <version>` is always written, as the standard requires of exporters | yes |
| 3.1.18 | `m:` macro | Expanded by the parser. `; m:` is kept | Not reconstructed, events only | events |
| 3.1.18 | `r:` remark | Dropped: the standard says to ignore it | n/a | **no** |
| 3.1.18 | `s:` symbol line | Applied as decorations (§4.15) | Not generated: inline decorations are written instead | events |
| 3.1.18 | `U:` user-defined symbol | Resolved by the parser (§4.16). `; U:` is kept | Not generated | events |
| 3.1.18 | `V:` voice | The first two voices become `ch0:` / `ch1:`, with the name and clef in a comment. **Gap:** voice 3 and above are dropped with a warning | Each channel becomes `V:1` / `V:2`. Drum-only channels become a percussion voice (§4.6) | yes for 2 voices |
| 3.1.18 | `W:` words after the tune | `; W:` | `W:` | yes |
| 3.1.18 | `w:` aligned lyrics | `; w:` after the bar line. **Gap:** the alignment to notes is lost | `w:` restored only from comments, unaligned | **partial** |
| 3.2 | Inline fields `[K:…]` `[M:…]` `[L:…]` `[Q:…]` `[V:…]` `[P:…]` `[I:…]` | Applied at that point in the music | Written inline where a key, meter or channel changes | yes |
| 3.3 | `+:` continuation | Joined (with a space for string fields) | Long comments wrapped to `+:` | yes |
| (2.x) | `%` comments, `%abc-2.1` | `;` comments | `;` comments → `%` comments | yes |

**Fields with no TIAMAT counterpart beyond a comment:** every string field, `P:` part names, `w:`
alignment, `r:`, macros, user symbols, voices past two, and the lydian, mixolydian and locrian modes.

---

## 4. Section 4, tune body, mapping by subsection

The test cases for each subsection are in §5.

| § | ABC construct | ABC → TIAMAT | TIAMAT → ABC | Gaps |
| --- | --- | --- | --- | --- |
| 4.1 | Pitch letters and `,` `'`, mixed (`C,',`), `octave=` in K:/V: | Absolute notes (§1.2) | Canonical spelling | Notes outside c1–b7 |
| 4.2 | `^ = _ ^^ __` accidentals + bar propagation | Resolved to sharps | Spelled for the key None for pitch: a flat is the sharp below. Only the written spelling is lost, and the ABC emitter recovers it from the key. Microtones (`^/`) are rounded to the nearest semitone with a warning |
| 4.3 | Lengths `A2 A3/2 A/ A//`, down to 1/128 | `@` weights, beat groups, merged sub-cycles (§1.1) | Rational durations; L chosen by the emitter | Fixed-point timing error (§1.1). Weights above 15 force nesting |
| 4.4 | Broken rhythm `> >> >>> < << <<<` | Weights 3:1, 7:1, 15:1 | `>` / `<` written when a pair has a 3:1 or 1:3 ratio, else explicit lengths | none |
| 4.5 | `z` `x` rests; `Z`n `X`n bar rests | `~`; `~!n` at top level | `~` → `z`; a run of whole-bar rests → `Zn` | `x` (invisible) becomes `z` |
| 4.6 | Clefs, `middle=`, `stafflines=` | Ignored (they only affect display) | A clef picked from the voice's range | display only |
| 4.6 | `transpose=`, `octave=`, `+8`/`-8` clefs | Applied to playback pitch | Plain pitches, no transpose | Not reconstructed |
| 4.6 | `perc` clef | **Drum convention (proposal):** with `%%percmap` honored, `F`→`kd`, `c`→`sn`, `g`→`hh`, `a`→`cr`, `f`→`rd`; unmapped → nearest by GM family | Drum events → `V:drums clef=perc` + `%%percmap` lines | ABC 2.1 has no standard percussion mapping, so this is our convention |
| 4.7 | Beams, back quotes | Ignored | Spaces at beat boundaries | display only |
| 4.8 | Bar lines `\| \|] \|\| [\| .\| [\|]` | Bar boundaries; `\|]` / `\|\|` also end sections | `\|`, `\|]` at the end | Bar-line style is lost |
| 4.8 | `\|:` `:\|` `::` `\|::` `::\|` | `!2`, `!3` … (§1.3); an end-repeat with no start goes back to the tune start or the last `\|\|` / `:\|` | `!n` on a top-level group → `\|:` … `:\|` (`n` > 2 → `\|::`…) | none |
| 4.9 | `[1` `[2`, `\|1` `:\|2` | Alternator at the end of a repeat group | An alternator ending a `!n` group → endings | Endings of unequal length are unrolled |
| 4.10 | Variant endings `[1,3` `[1-3` with `P:` | Alternator choices repeated per pass | An alternator with repeated choices → variant endings | none |
| 4.11 | Tie `-` (also across bars), dotted tie | Durations merged; across a bar, the bars merge into one group: `[… e4@2 …]@2` | A note crossing a bar line is split with `-` | none. Ties and repeated notes stay distinct, because TIAMAT retriggers every event |
| 4.11 | Slurs `()` `.()` | Ignored, info warning | n/a | **Gap:** legato/phrasing (closest is `adsr=1`, which is not scoped, so it is not used) |
| 4.12 | Grace notes `{…}` `{/…}`, broken-rhythm transparency | Dropped by default. Option `steal`: the graces take 1/8 of the main note, `[[g5 a4@7] …]` | Not generated | Grace notes have no length of their own in ABC, so any rendering is a choice |
| 4.13 | Tuplets `(2`–`(9`, `(p:q:r`, compound-meter default q | Weighted sub-cycle (§1.1), exact | A sub-cycle of p equal events in a binary context → `(p`; otherwise `(p:q:r` | none |
| 4.14 | Dynamics `!pppp!`…`!ffff!` `!sfz!` | `vol=` (table below). Re-emitted at top level so they outlast the bar (`vol` is scoped to its `[...]`, *verified*) | `vol=` changes → dynamics | 16 volume steps |
| 4.14 | `!crescendo(!` … `)` / diminuendo | Option: `vol=` interpolated across the notes; default dropped | Not generated | approx. |
| 4.14 | Staccato `.` | Option: `[note ~]` (half length); default dropped (notes already decay with `adsr=0`) | Not generated | approx. |
| 4.14 | Roll `~`, trill `T`, mordents `M` `P`, turns | Option `expand`: roll → `[a b a g a]`, trill → `[a b]*k`, mordent → `[a b a@6]`; default dropped | Not generated | approx. |
| 4.14 | Fermata `H` / `!fermata!` | Dropped (it would break the bar grid) | n/a | **Gap** |
| 4.14 | `!segno!` `!coda!` `!D.S.!` `!D.C.!` `!dacoda!` `!fine!` | Unrolled into play order | n/a | Structure flattened |
| 4.14 | Accent, tenuto, fingering, bowing, breath, phrase marks, `!+!` `!snap!` `!slide!` `!wedge!` `!open!` `!thumb!` | Dropped, info warning | n/a | **Gap** (no articulation) |
| 4.14 | `!arpeggio!` | With chords `split`: ch1 enters a 1/16 later; else dropped | n/a | approx. |
| 4.15 | `s:` symbol lines | Same as inline decorations | Inline | none |
| 4.16 | `U:` redefinable symbols, default set, `!nil!` | Resolved by the parser | Not generated | none |
| 4.17 | Chords `[CEG]`, unisons `[DD]`, chord-length rule | Default (D6): an emulated arpeggio, `[c4 e4 g4]*n` for the chord's duration. Option `top`: top note. Option `split`: top → ch0, bottom → ch1 (if ch1 is free) | Two channels with the same rhythm stay as `V:1` / `V:2` (no chord merging) | **Gap:** only 2 voices of polyphony |
| 4.17 | `&` voice overlay | ch1 if free, else dropped | n/a | as above |
| 4.18 | Chord symbols `"Am7"` `"C/E"` | Default: dropped with info. Option `bass`: root (or `/bass`) in octave 2 on ch1, held until the next symbol | n/a | Harmony becomes a bass line at best |
| 4.19 | Annotations `"^text"` | `; ^text` comment after the bar | `;` comment → `%` comment | Placement lost |
| 4.20 | Construct order (`~^c'3`, `"Gm7"v.=G,2-`) | Parser conformance only | Emitter writes the canonical order | none |

**Dynamics ↔ `vol`.** The standard's MIDI velocity is scaled to 0–15 (`round(v·15/127)`). The reverse
direction takes the nearest mark. `vol=0` stays a note at `!pppp!` with a warning.

| ABC | `!pppp!` `!ppp!` | `!pp!` | `!p!` | `!mp!` | `!mf!` | `!f!` | `!ff!` | `!fff!` `!ffff!` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| velocity | 30 | 45 | 60 | 75 | 90 | 105 | 120 | 127 |
| `vol=` | 4 | 5 | 7 | 9 | 11 | 12 | 14 | 15 |

No `vol=` is emitted until the first dynamic mark, because TIAMAT's default of 15 is louder than ABC's
default of mf.

### 4.x TIAMAT constructs, mapped back to ABC

| TIAMAT | ABC | Gap |
| --- | --- | --- |
| `[...]`, `@n` | Notes with rational lengths, tuplets where needed | none |
| `x*n` | Repeated notes at 1/n the length | none |
| `x!n` at top level | `\|: :\|`, or unrolled inside a bar | none |
| `<...>` | Unrolled over passes. The ABC covers the program's period, the LCM of alternator lengths (capped at 64 bars, with a warning). Endings are recovered where §1.3 applies | Long periods get truncated |
| `?`, `<?...>`, `ra` | **Gap.** One seeded realization is written, with a warning that the ABC is one take of a random program | Randomness lost |
| Numbers `0`–`15`, `n`, `n=`, arithmetic, `ch0`/`ch1` | Evaluated to concrete notes | The relation is lost. The text no longer says "up a step" |
| Drums `kd` `sn` `hh` `cr` `rd` | Percussion voice (§4.6 convention) | Our own convention |
| `vol=` | Dynamics | Quantized |
| `vol=p0`/`p1`, `bend=`, `freq=`, `\|~`, `\|\|~` | **Gap.** `% tiamat: …` comment | ABC has no pitch bend (abc2midi has `%%MIDI pitchbend`; not used) |
| `adsr=` | **Gap.** `% tiamat: adsr=1` | No envelope in ABC |
| `tuning=` | **Gap.** comment | |
| `ch2:`+ | Ignored (no hardware channel) | |

---

## 5. Spec test cases (one or more per section 4 item)

The standard's own examples go in `test/abc/standard/` under their license (D1), one file per
example, named by section (`4.04_broken_rhythm.abc` and so on). They get the same goldens and checks.
The fragments below are **our own**. They pin down edge cases and options the examples do not cover. Unless a case says otherwise, the header is `X:1`, `M:4/4`, `L:1/8`, `K:C`, the tempo is step
= bar, and all options are at their defaults. Each case becomes a file in `test/abc/spec/` with these
goldens:

- `.tmt`, the ABC → TIAMAT result
- `.rt.abc`, the round trip
- `.warn`, the expected warnings

| Case | ABC input | Expected TIAMAT | Notes / round trip |
| --- | --- | --- | --- |
| 4.1a pitch octaves | `L:1/4` `C, C c c'\|` | `[c3 c4 c5 c6]` | Round trip is the same text |
| 4.1b mixed marks | `L:1/4` `C,', C' c,' C\|` | `[c3 c5 c5 c4]` | Round trip → `C, c c C\|` |
| 4.1c range edges | `L:1/2` `C,,, b''\|` | `[c1 b7]` | |
| 4.1d out of range | `L:1/2` `C,,,, C\|` | `[c1 c5]` (voice shifted up an octave) | warn approx |
| 4.1e octave= | `K:C octave=1` `L:1/2` `C c\|` | `[c5 c6]` | |
| 4.2a accidentals | `L:1/4` `^F _B =B ^^C\|` | `[f#4 a#4 b4 d4]` | |
| 4.2b key + propagation | `K:F` `L:1/4` `B ^B _E E\|E4\|` | `[a#4 c5 d#4 d#4] [e4]` | Propagation ends at the bar line. Round trip → `B c _E E\|=E4\|` |
| 4.2c enharmonic wrap | `L:1/2` `_C ^B\|` | `[b3 c5]` | |
| 4.3a multipliers | `L:1/16` `A4 A2 A A A8\|` | `[a4 [a4@2 a4 a4] a4@2]` | beat-grouped |
| 4.3b divisors | `M:2/4` `A/ A// A// A3/2 A/ A\|` | `[a4@2 a4 a4 a4@6 a4@2 a4@4]` | flat (a note crosses a beat) |
| 4.3c weight overflow | `L:1/16` `A15 A/2 A/2\|` | `[a4@15 [a4 a4]]` | merged sub-cycle |
| 4.4a broken | `M:2/4` `a>b c<d\|` | `[[a5@3 b5] [c5 d5@3]]` | Round trip is the same text |
| 4.4b equivalence | `M:2/4` `L:1/16` `a3b cd3\|` | same as 4.4a | |
| 4.4c double | `M:2/4` `a>>b c2\|` | `[[a5@7 b5] c5]` | |
| 4.5a rests | `z4 x4\|` | `[~ ~]` | warn info (x → z) |
| 4.5b bar rests | `Z4\|CDEF GABc\|` | `~!4 [c4 d4 e4 f4 g4 a4 b4 c5]` | Round trip → `Z4\|` |
| 4.6a transpose | `K:C transpose=-2` `c2 d2 e2 f2\|` | `[a#4 c5 d5 d#5]` | Round trip loses `transpose` and writes the sounding pitches |
| 4.6b octave clef | `K:C clef=treble-8` `C2 E2 G2 c2\|` | `[c3 e3 g3 c4]` | |
| 4.6c display-only clef | `K:C clef=alto middle=C` `C2 E2 G2 c2\|` | `[c4 e4 g4 c5]` | |
| 4.6d percussion | `K:C clef=perc` `F2 c2 F2 c2\|` | `[kd sn kd sn]` | Round trip → percussion voice |
| 4.7 beams | `ABC2DE` vs `AB C2 DE` vs `` A`B`C2DE `` (each with `F\|`) | identical | |
| 4.8a repeat | `\|: CDEF GABc :\|` | `[c4 d4 e4 f4 g4 a4 b4 c5]!2` | Round trip is the same text |
| 4.8b multi-bar | `\|: CDEF GABc \| cBAG FEDC :\|` | `[[c4 d4 e4 f4 g4 a4 b4 c5] [c5 b4 a4 g4 f4 e4 d4 c4]]@2!2` | verified |
| 4.8c `::` | `\|: CDEF GABc :: cBAG FEDC :\|` | `[c4 …]!2 [c5 …]!2` | |
| 4.8d triple | `\|: CDEF GABc ::\|` | `[c4 …]!3` | Round trip → `\|: … ::\|` |
| 4.8e implied start | `CDEF GABc :\| c8\|` | `[c4 …]!2 [c5]` | |
| 4.9a endings | `\|: CDEF GABc \|1 cBAG FEDC :\|2 c8 \|]` | `[[c4 d4 e4 f4 g4 a4 b4 c5] <[c5 b4 a4 g4 f4 e4 d4 c4] [c5]>]@2!2` | verified |
| 4.9b two-bar endings | endings 2 bars each | `[[…] <[[…] […]] [[…] […]]>@2]@3!2` | verified form |
| 4.9c unequal endings | 1-bar first, 2-bar second | unrolled | warn info |
| 4.10a variant | `P:A4` … `[1,3 cBAG FEDC :\|[2,4 c8 :\|` | `[[…] <[1,3 ending] [2,4 ending]>]@2!4` | |
| 4.10b range | `[1-3 … :\|[4 … \|]` | `<E E E F>` | |
| 4.11a tie in bar | `c4-c4\|` | `[c5]` | |
| 4.11b tie across bars | `C4 E4-\|E4 G4\|` | `[c4 e4@2 g4]@2` | Round trip → `C4 E4-\|E4 G4\|` |
| 4.11c tie vs repeat | `c4 c4\|` | `[c5 c5]` | must not merge |
| 4.11d slur | `(CDEF) (GABc)\|` | `[c4 d4 e4 f4 g4 a4 b4 c5]` | warn info |
| 4.12a grace drop | `{g}A2 B2 c4\|` | `[a4 b4 c5@2]` | warn dropped |
| 4.12b grace steal | same, `graces: 'steal'` | `[[g5 a4@7] b4 c5@2]` | |
| 4.12c transparency | `M:2/4` `A<{g}A A2\|` | `[[a4 a4@3] a4]` | |
| 4.13a triplet | `M:2/4` `(3abc d2\|` | `[[a5 b5 c5] d5]` | Round trip is the same text |
| 4.13b p:q:r | `(3:2:2 G4c2 d4\|` | `[[g4@2 c5] d5]` | Round trip → `(3:2:2 G4c2 d4\|` |
| 4.13c compound default | `M:6/8` `(2ab c3\|` | `[[a5 b5] c5]` | q = 3 in compound meter |
| 4.13d quintuplet | `(5abcde f2 g2 a2\|` | `[[a5 b5 c5 d5 e5] f5 g5 a5]` | 5 in the time of 2 eighths (q = 2 in simple meter) |
| 4.14a dynamics | `!p!C2 D2 !f!E2 F2\|G8\|` | `vol=7 [c4 d4 vol=12 e4 f4] vol=12 [g4]` | Round trip → `!p!` … `!f!` |
| 4.14b staccato | `.C.D.E.F G4\|`, `staccato` option | `[[c4 ~] [d4 ~] [e4 ~] [f4 ~] g4@4]` | default: plain notes + warn |
| 4.14c roll | `~A2 B2 c4\|`, `ornaments: 'expand'` | `[[a4 b4 a4 g4 a4] b4 c5@2]` | approx; default drops |
| 4.14d trill | `TA4 B4\|`, expand | `[[a4 b4]*4 b4]` | |
| 4.14e D.C. al fine | Bars with `!fine!` and `!D.C.!` | Unrolled play order | |
| 4.14f unplayable | `vAuB !tenuto!C !breath! D …` | Plain notes | One warning per kind |
| 4.15 symbol line | `C2 C2 E2 A2\|` + `s: !p! * !f! *` | same as inline `!p!C2 C2 !f!E2 A2` | |
| 4.16 U: | `U: W = !p!` then `WC2 …` | `vol=7` before c4 | also the default set and `!nil!` |
| 4.17a chord arp (default) | `L:1/4` `[CEG]2 [FAc]2\|` | `[[c4 e4 g4]*3 [f4 a4 c5]*3]` | Low to high, `*n` picked so each note lasts 2–4 frames (here 30 frames / 9 ≈ 3.3). Round trip → `[CEG]2 [FAc]2`, with the arpeggio detected as a chord |
| 4.17a′ chord top | same, `chords: 'top'` | `[g4 c5]` | |
| 4.17b chord split | same, `split` | `ch0: [g4 c5]` / `ch1: [c4 f4]` | Round trip → 2 voices |
| 4.17c unison / length | `[DD]4 [C2E2G2]2\|` | `[d4 g4]` | Unison → one note. Inner and outer lengths multiply (2×2) |
| 4.18a symbols drop | `"Am"A2 c2 "E7"e2 ^g2\|` | `[a4 c5 e5 g#5]` | warn info |
| 4.18b symbols bass | same, `bass` | `ch0: [a4 c5 e5 g#5]` / `ch1: [a2 e2]` | `"C/E"` uses e2 |
| 4.19 annotation | `"^slow" C8\|` | `[c4] ; ^slow` | |
| 4.20 construct order | `"Gm7"(v.=G,2~^c'2) z4\|` | `[g3 c#6 ~@2]` | parse conformance |
| 3.2 inline meter | `M:6/8` `E2E EFE\|E2E EFG\|[M:9/8] A2G F2E D2\|` + one more 9/8 bar | Bars weighted 6:9 in groups of whole steps (§1.4) | |
| 3.x key modes | `K:Ador`, `K:GMix`, `K:Bb`, `K:none` | `key=a scale=2`, `key=g` + comment, `key=a#`, `scale=4` | |

**TIAMAT → ABC cases** (the existing programs in `test/tmt/` are the inputs):

- `example_00_korobeiniki`, `example_01_scale`, `example_02_entertainer` (2 channels) and
  `example_07_korobeiniki_2ch`.
- `example_06_amen_break` (drums and alternators).
- `example_04_ring_tone_revisited` (arithmetic, evaluated).
- `example_05_quick_arpeggiation`, `test_01_alternator` and `test_04_skip_operator` (random: seeded,
  with a warning).

---

## 6. Gap summary and optional language changes

| Gap | Workaround in the translator | Optional compiler change that would close it |
| --- | --- | --- |
| No tempo | step = bar, or bar grouping (§1.4) | **Decided:** a `tempo=` setting that scales `BASE_CPS` (D5, §1.4) |
| Lydian, mixolydian and locrian modes (`K:GMix`, `K:DMix` and `K:ADor` are common in Irish tunes) | Pitches are exact. Only `key=` plus a comment is written, so numbered steps don't follow the mode | Add `scale=6` lydian, `7` mixolydian, `8` locrian: three more rows in the `SCALES`/`INV_SCALES` tables in `scales.c` (`SCALE_COUNT` 6 → 9) |
| Flat spelling (cosmetic only: pitch and scale steps are unaffected) | Sharps; the ABC emitter respells for the key | Accepting `bb3`/`eb4` would only make translated text easier to read |
| Stretch and count above 15, nested `@` not multiplying | Alternator trick, splitting, unrolling | Larger counts, or multiplying nested stretch |
| No named patterns | Unroll `P:` | `let`-style patterns (already listed) |
| `@` inside alternator choices mis-times the cycle | Stretch the alternator instead | Fix or document; add a golden test either way |
| Polyphony above 2 voices, chords | Top note / split | Hardware limit |
| Articulation, slurs, fermata, graces, ornaments | Drop or expand by option | — |
| No hold/tie event, so a tie can't cross a top-level step | Merge bars into one group | A hold symbol (Strudel `_`) |
| Randomness, bends, paddles, adsr, tuning in ABC | Seeded take + `% tiamat:` comments | — |
| Chords on one channel, chord symbols, `!arpeggio!` | Top note, or an emulated arpeggio `[g4 e4 c4]*n` | **Arpeggio stacks**, §6.1 |
| `!slide!`, grace scoops, glissando | Dropped | **Glide (portamento)**, §6.2 |
| Pickups: the first pass has no pickup, and a pickup before a repeat that is not the whole tune is unrolled | Move the pickup into the short last bar (§10) | **Intro and shrink**, §6.3 |

Everything below is a proposal that is not being pursued now (D8).

### 6.1 Proposal: arpeggio stacks

Chiptune music plays a chord on one voice by cycling its notes faster than the ear separates them.
TIAMAT can already write this as `[c4 e4 g4]*5` ("Quick arpeggiation" does). The translator can emit
that form **today**, and it is the default (D6), choosing `*n` so each note lasts about 2–4 frames.
The cost is that `n` is tied to the note's length, counts stop at 15, and the code is bulkier.

The proposal uses Strudel's stack syntax, already listed under "not implemented", with a
chip-specific meaning:

```
[c4,e4,g4]        ; on one channel: arpeggiate c4 e4 g4 for the event's whole duration
arp=2             ; frames per arpeggio note, 1..15; scoped like vol (default 2)
```

- The stack is one event, so it takes weights and operators like a note: `[c4,e4,g4]@2`.
- The player cycles the pitches at `arp=` frames each, independent of note length.
- On the IL side it is a new event type holding 2–4 pitches. The driver cycles `channel_note`, as it
  already does for bends.

Gaps it closes:

| Gap | With stacks |
| --- | --- |
| §4.17 chords | `[CEG]2` ↔ `[c4,e4,g4]`. This is exact in **both** directions and round-trips, unlike top-note or split |
| §4.17 `&` overlay, and voices 3 and above | Folded into stacks on the voice that plays at the same time, as an option |
| §4.18 chord symbols | Option `chordSymbols: 'arp'`. `"Am7"` → `[a2,c3,e3,g3]` on ch1, held until the next symbol. This gives a proper accompaniment instead of a bass line |
| §4.14 `!arpeggio!` (rolled chord) | A one-shot roll: `arp=` with a "play once, then hold the top note" flag. A smaller, optional extension |

It does not close more than two *simultaneous* voices, or tempo.

### 6.2 Proposal: glide (portamento)

The 7800 driver already bends a channel in 1/8-semitone steps (`bend_steps` in `src/a78/audio_driver.s`),
and `src/a26_demos/portamento.s` sweeps AUDF. A glide slides from the previous note's pitch to the
new note's pitch instead of jumping:

```
glide=4           ; frames to slide into each note, 0 = off (default); scoped like vol and bend
[c4 [glide=6 g4] e4]   ; slide into g4 only; a cycle with one note costs no extra time
```

- The per-frame cost is one interpolation step per channel. It runs in the same place `bend` is
  applied, before the ring-tuning lookup.
- Intervals wider than the ±2 semitone `bend` range need the driver to walk the note table and not
  just the bend fraction. That is the main implementation question, on the 6502 most of all.

Gaps it closes:

| Gap | With glide |
| --- | --- |
| §4.14 `!slide!` | `[glide=3 note]`: a scoop into the note. ABC gives no start pitch, so it slides from the previous note (an approximation) |
| §4.12 grace notes | Option `graces: 'glide'`: a single grace becomes a short slide from the grace pitch into the main note, instead of stealing 1/8 of the note. It sounds closer to a flip or cut on a chip |
| Glissando (abcm2ps `!-(!`/`!-)!` and similar extensions, not in 2.1) | Read if present |
| TIAMAT → ABC | `glide=` → `!slide!` on the affected notes + `% tiamat: glide=n` for the round trip. ABC has no exact equivalent, so it stays lossy in that direction |

**Glide does not fix ties or slurs.** Those need notes that do *not* retrigger. A small companion
would close both: a hold event `_` (Strudel's elongation) or a `legato=1` setting that suppresses the
envelope restart when the pitch changes. Paired with glide, `legato=1` also gives real slurred
portamento.

### 6.3 Proposal: intro and shrink

A pickup (anacrusis) is the note or notes before the first full bar, like the `A` in
`M:6/8 … A|:dfa afd|…|D3 D2:|`. By convention the tune's last bar is short by the same amount, and
there are two ways to read it:

- **Literal ABC** (and programs that play it literally): the pickup is played once, and the repeat
  goes back to bar 1 without it, so the second pass starts an eighth early.
- **How musicians play it:** the pickup fills the short last bar, so it leads into every pass. Careful
  writers make this explicit by writing it in the bar: `D3 D2A:|`.

TIAMAT cannot write either one exactly, for two reasons:

1. **Nothing at the top level is shorter than a step.** Inside a cycle, weights give any fraction
   (`[~@5 a4]`), but a top-level item takes at least one whole step, and `@n` only lengthens it.
2. **Everything loops.** The program already loops forever; what is missing is a part that plays only
   once, before the loop.

Today the translator moves the pickup into the short last bar (§10). In a looping program that is the
musicians' reading on every pass but the first, which starts on bar 1 without its pickup. A pickup
before a repeat with music after it (`A|: … D3 D2:| d6|]`) has no short last bar to go into, so the
repeat is unrolled. First and second endings (`D3 D2 A`, then `D3 D2 ~`) would give the musicians'
reading there too, again without the first pickup.

The proposal adds two pieces:

- **A shrink operator:** the opposite of `@`, so a top-level item takes a fraction of a step and the
  next item starts right after it. The player makes this cheap: `@` divides a cycle's speed (Q8.8),
  and a shrink multiplies it. It needs a symbol other than `/`, which `reference.md` keeps for
  Strudel's slow-down (`x/2`), the opposite meaning.
- **An intro:** a part that plays once at the start and is skipped when the program loops, like a
  tracker's loop point.

Gaps it closes:

| Gap | With intro and shrink |
| --- | --- |
| Musicians' reading | Exact: the pickup, shrunk to its fraction of a step, in the intro; the loop as today |
| Literal reading | Exact: the pickup in the intro, and the short bar shrunk to its length |
| Pickup before a repeat that is not the whole tune | The pickup goes in the intro; no unrolling |
| Meter changes and partial bars generally | A short bar is one shrunk step instead of a padded or merged one |
| TIAMAT → ABC | An intro becomes the music before `\|:`, and a shrunk step a short bar |

---

## 7. Tests

### 7.1 Corpus (real files, not synthesized)

| Source | License | Use |
| --- | --- | --- |
| [O'Neill's Music of Ireland, O'Neill's Project transcriptions](https://trillian.mit.edu/~jc/music/book/ONeills/_1850) (1850 tunes, one file per tune) | GPLv2 or later ([Copyright.html](https://trillian.mit.edu/~jc/music/book/ONeills/_1850/Copyright.html)); the 1903 music is public domain | **Primary.** Curate about 40 tunes for coverage: jigs (6/8), slip jigs (9/8), reels (4/4, `C\|`), hornpipes (broken rhythm), polkas (2/4), airs (3/4, long notes, ties), triplets, rolls, grace notes, first/second endings, pickups, and keys including Dorian, Mixolydian, minor, F and B♭. Store them in `test/abc/corpus/oneills/` with a NOTICE crediting the transcribers. Take a subset: the site asks to be contacted before mirroring the whole collection |
| Nottingham Music Database (jukedeck/nottingham-dataset) | GPLv3 for the repo; the original NMD states no license | **Left out (D2)** |
| TheSession data (and IrishMAN, folk-rnn, which derive from it) | ODbL, plus a preface banning processing "in any way with Large Language Models" | **Left out (D2).** The translator itself would comply, but this repo's development has Claude reading test inputs and goldens |
| ABC standard examples | CC BY-NC-SA 3.0 | `test/abc/standard/`, separately licensed (D1) |

The corpus is chosen with a small coverage script: count which §4 features each candidate file uses,
then greedily pick files until every feature is covered. Fetching the files happens once, by hand, with
your approval. The build never downloads anything.

### 7.2 Layout

```
test/abc/spec/<case>.abc           our fragments (§5)
test/abc/spec/<case>.tmt           golden ABC → TIAMAT
test/abc/spec/<case>.rt.abc        golden round trip
test/abc/spec/<case>.warn          golden warnings
test/abc/corpus/<source>/*.abc     real tunes + NOTICE (+ the same goldens)
test/abc/tmt2abc/                  goldens for test/tmt programs → ABC
scripts/run_abc_tests.mjs          node runner
test/abc/examples/*.abc            real tunes (Karri's melody), with the same goldens
test/abc/evaluator_skip.txt        test/tmt sections the evaluator does not reproduce
```

`make test-abc` runs the suite, and `test-golden` depends on it. Like the golden runner, it accepts
`--only GLOB` and `--update`.

### 7.3 What "same musical meaning" means and how it is checked

**Equivalence.** For each voice or channel, compare the expanded list of `(onset, duration, pitch|rest|drum)`
after playing repeats, endings and parts in order. Times are measured in steps (bars). Rests next to each
other are merged. Anything the case's `.warn` file records as dropped is excluded.

Each ABC test case gets four checks:

1. **Text golden:** the ABC → TIAMAT output matches `.tmt`.
2. **Compiler oracle:** the `.tmt` is compiled and played with `tiamat_test`. Its playback log (the
   `NNN: Ch0: e5 …` lines, which `run_tmt_golden_tests.py` already parses) must match the events the JS
   expander derived from the ABC, within ±1 frame per onset plus 0.5% cumulative. This tests the
   translator against the real compiler, not against itself. The same check confirms the program
   compiles and fits in 512 bytes.
3. **Round trip:** the events of ABC → TIAMAT → ABC match the events of the original ABC. The text
   matches `.rt.abc`.
4. **Fixed point:** TIAMAT → ABC → TIAMAT reproduces the `.tmt` text exactly.

The TIAMAT → ABC cases get the same checks in reverse. The JS evaluator's events must match
`tiamat_test`, which validates the evaluator itself.

Optionally, abcjs (D3) can serve as an independent oracle for check 3. Its synth sequence gives note
events for the original ABC, which guards against our expander and emitter sharing a misreading of the
standard.

---

## 8. Web page: `site/translate.html`

Since renamed: the page is `site/tools.html`, **Tools** in the nav, and the translator is its first
(and so far only) section, `#abc-translator`. The design below is otherwise as built.

Add **Translator** to the site nav (`index.html`, `tiamat78.html`, `demos.html` and `downloads.html`)
and to `make site`, which already copies `site/*.html` and `site/js/*.js`. The page uses the shared
`site.css` and `theme.js`.

```
┌ TIAMAT  Tiamat 7800  Demos  Translator  Downloads  GitHub ─────────────────────────┐
│ [Tune: 3 — The Silver Spear ▾]   Options ▸                                         │
├────────────────────────────────────┬───────────────────────────────────────────────┤
│ ABC                     [Open] [⤓] │ TIAMAT              [Open] [⤓] [Copy] [▶ 7800] │
│ ┌────────────────────────────────┐ │ ┌───────────────────────────────────────────┐ │
│ │ X:1                            │→│ │ ; T:The Silver Spear                      │ │
│ │ T:The Silver Spear             │ │ │ key=d scale=0                             │ │
│ │ M:C| L:1/8 K:D                 │←│ │ ch0:                                      │ │
│ │ |:FA (3AAA BAFA|...            │ │ │ [[f4 a4 [a4 a4 a4]@2 ...]...]@8!2         │ │
│ └──── drop .abc here ────────────┘ │ └──────────── drop .tmt here ───────────────┘ │
│                                    │ 412 / 512 bytes ▓▓▓▓▓▓▓░  21 / 24 rows        │
├────────────────────────────────────┴───────────────────────────────────────────────┤
│ Notes (6): ⓘ 4 grace notes dropped (line 7) · ≈ tempo Q:1/2=100 → 1 bar/sec …      │
└────────────────────────────────────────────────────────────────────────────────────┘
```

**Converting**
- Both panes are editable. Editing one side converts it into the other after a short pause. The pane
  being edited is the source; the other is marked as output until you edit it.
- Dropping a file on either pane loads it there: `.abc`, `.tmt` or `.txt`, with the type detected by
  content. **Open** does the same through a file picker.
- A multi-tune ABC file fills the **Tune** picker (from `X:`/`T:`).

**Options:** tempo (setting / bar / match `Q:`), chords (arpeggio / top / split), chord symbols (drop / bass), ornaments
(drop / expand), grace notes (drop / steal), repeats (compress / unroll), comments (keep / ASCII /
strip). Options are saved in localStorage, like the theme.

**Notes panel:** every warning, grouped by severity. Clicking one highlights the source line.

**Meters:** estimated compiled bytes against 512, and rows/columns against the 7800 editor's 40 × 24.
They turn red when over, with a hint to try "strip comments" or "compress repeats".

**Actions**
- **Copy** and **Download** (`.tmt` / `.abc`).
- **▶ 7800:** opens `tiamat78.html`, which loads the TIAMAT program into the editor and plays it,
  and offers to add it to the macro tank (see §10).
- **Examples:** a few O'Neill's tunes from the corpus, credited.

**Later, optional:** a staff preview of the ABC pane with abcjs (D3), and click-to-highlight between a
TIAMAT bar and its ABC bar using the IR source positions.

---

## 9. Phases

1. **IR, ABC parser, single-voice ABC → TIAMAT** (pitch, lengths, broken rhythm, tuplets, ties, rests,
   key, bar weighting). Add node to tools.mk and CI. The spec tests for §4.1–4.5, 4.7, 4.11 and 4.13
   run with the compiler oracle.
2. **Structure and options:** the `tempo=` compiler change (with its golden test and docs); repeats, endings, variants, parts and D.C./D.S. compression; tempo
   matching; chords, chord symbols, grace notes, ornaments, dynamics, percussion; size estimate.
   The remaining §4 spec tests.
3. **TIAMAT → ABC:** the TIAMAT parser and evaluator (port of the `scales.c` arithmetic), the ABC
   emitter, round-trip and fixed-point checks, and the `test/tmt` → ABC goldens.
4. **Corpus:** the coverage script, the curated O'Neill's files and the standard's examples, each
   folder with its license or NOTICE, and goldens.
5. **Page:** `translate.html`, the nav link, the macro-tank handoff and the meters.
6. **Later:** the abcjs staff preview; the proposals in §6.1–6.2 if wanted.

---

## 10. Implementation notes (phases 1–3)

What the code does where it differs from, or adds to, the plan above.

- **`tempo=` (D5)** compiles to `0x70`, the code of `ra`: `ra` is read only and `tempo` write only, so
  `tempo=4` sets the tempo and `tempo` read as a value is a random note. It is global, scales the
  frame clock (`global_clock` advances `tempo * 4` a frame instead of 32), and lasts until changed;
  0 plays as 1, and slow tempos lengthen the decay. `tiamat_test` logs `tempo n` when it changes. The
  translator's default is now `tempo: 'setting'`: `Q:` becomes the nearest `tempo=` (with an `approx`
  warning past 2%), written with channel 0's settings, and the reverse writes an exact `Q:` from
  `tempo=`. Only the starting tempo becomes `Q:`; later changes are dropped with a warning. The
  evaluator returns a tempo map, and the test runner converts steps to frames with it.
  `tempo: 'bar'` and `'match'` are still options.
- **`@` and `!` on an alternator choice** stretch and repeat that choice within the visit:
  `<cr@3 sn>!3` plays cr for 3 steps. That is the "mis-timing" in §1.3, and the evaluator models it.
- **Bars in a group are always bracketed** (`[[g4] [c5 e5 g5]@3 …]`), so the reverse direction can tell
  a group of bars from one bar.
- **Pickups.** A pickup of at most half a bar that completes the tune's (or the repeat's) short last
  bar is moved to the end of that bar, so the bars fall on whole steps and long repeats can split. In
  a looping program this plays the same, except that the first pickup comes one pass later. A pickup
  that completes nothing gets a leading rest. §6.3 proposes the language change that would make
  pickups exact (not being pursued).
- **A repeat of the whole tune** (one `|: … :|` with no endings, in every voice, all the same length)
  is played once and left to the program's loop, with an `info` warning: Karri's melody is 16 plain
  bars (263 bytes). With `repeats: 'unroll'` it is still written out. The reverse direction then has
  no repeat signs to restore.
- **No bar lines.** A bar longer than `M:` is split at the bar length (Karri's melody has no bar lines).
  With no `M:`, the tune is read as 4/4.
- **The fixed-point check ignores comments.** A fragment gains an ABC header on the way back.
- **`&` overlays** play on channel 1 when the tune has one voice: the first overlay of each bar, padded
  with a rest or cut to the bar, with the bar's D.C./D.S. marks so it unrolls the same. They come
  before the chord symbol bass and split chords. With two voices they are dropped with a warning.
- **Not done:** transposing macros are not supported;
  crescendo/diminuendo, staccato-as-default and `!arpeggio!` are dropped.
- **TIAMAT → ABC** plays the program until its alternators are back on their first choice (at most 16
  passes or 64 steps), detects repeats from `!n` and alternator periods, endings from a trailing
  alternator, `[M:]` changes from runs of bars of another length, and fast rising `[c4 e4 g4]*n`
  arpeggios of 3–4 notes as chords.
- **A second label for a channel** fails to compile, and anything before the first label is channel 0,
  so `key=d4 ch0: c4` fails. It used to report "unexpected operator"; it is now error 10, "channel used
  twice". The emitter writes `key=`/`scale=` (and `tempo=`) after each channel label.
- **`tiamat_test`** read source into a 96 x 20 grid, smaller than the 7800 editor's 40 x 24. Its grid
  is now 96 x 31 (the host build's source index row offsets are 16-bit), so the test runner compiles
  the translator's output as written.
- **Evaluator exceptions:** the Q8.8 speed-calibration sections drift more than the 0.5% tolerance, and
  the paddles-as-notes section needs paddle input (`test/abc/evaluator_skip.txt`).

### Phase 5, the page

- **The 7800 compiled 23 rows, not 24** (found by typing a 24-row translation into the emulator: error
  3). `read_token` stopped one row before the end of the source buffer. Fixed in the compiler: the
  whole buffer is source, ended by a 0 at `REPL_BUFFER_SIZE` that `repl_init` now writes (it wrote a
  space). `tiamat_test` reads all 32 rows of its grid; `test_14_program_size` has a section on the last row.
- **Play on 7800** leaves `{title, code}` under its own localStorage key, `tiamat7800-import`.
  `tiamat78.js` takes it when the page opens and asks, in a dialog, whether to add it to the macro
  tank ("Yes, add it" / "No, just play"; the suggested name gets the lowest free number if the tank
  already has one by that name), so repeated plays don't fill the tank. Either way, once the ROM has
  booted it writes the program straight into the editor buffer (`js7800.Memory.Write` into
  `repl_storage`, which the display list draws from), checks it reads back, and sends Esc U. That
  takes about a second; typing it key by key took 45 for a 23-row tune. Writing the tank's own key
  would have replaced the example snippets when the tank has never been saved.
- **Examples** are files that `make site` copies into `build/site/examples/`: `lantern_street.abc`
  (an original jig Claude composed for the page, tested in `test/abc/examples/`), Karri's melody, and four `test/tmt`
  programs. The O'Neill's tunes join them in phase 4.
- **TIAMAT → ABC takes no options**, so the options only apply when ABC is the source.
- **Not done:** click-to-highlight between a TIAMAT bar and its ABC bar (phase 6). A note with a
  source line selects that line in the source pane.

### Phases 4 and 6: corpus, standard examples, abcjs

- **The compiler accepted 488 bytes, not 512** (found when a 501-byte translation failed). It kept
  `IL_MAX_TOKEN_BYTES` (24) free before every token, the end of the source included. Fixed: each write
  in the compiler first reserves exactly what it adds (`reserve()` in `tiamat.c`), so a program can
  fill the 512 byte buffer and nothing is written past it. `test_14_program_size` compiles 512 bytes
  and rejects 513. The same work found `apply_operator` keeping an output offset in a `uint8_t`: a `?`
  past byte 255 wrapped its cycle around the wrong event; it is an `offset_t` now.
- **Corpus.** All 39 O'Neill's block files (2009 tunes) were fetched to a scratch folder;
  `scripts/abc_corpus_coverage.mjs` chose 40, one transcription per tune. Of the 2009, about 1220 are
  too big for the cartridge (at the 488 byte limit of the time), a handful have bars the translator
  cannot write, 54 have more rows than `tiamat_test` read, and about 735 fit every limit.
- **What the corpus fixed in the translator:**
  - Bars longer than `M:` that are not a whole number of bars (runs written into airs, typos) are
    played faster to fit the bar (`approx`), not split; split pieces left the tune off the step grid.
  - A group that never lands on a whole step pads its first short bar (a pickup into a later part, a
    short bar) instead of failing past 15 steps. A padding rest goes into the bar, shared by its copies
    in an unrolled repeat; the realized events include any rest that cannot.
  - After padding, bars are grouped again, so they stand as their own steps.
  - In a cycle whose weights total a power of two, a rest of another weight is split
    (`~@6` → `~@4 ~@2`): Q8.8 speeds are exact only for power-of-two ratios.
  - Lines are wrapped counting the closing brackets and suffixes that follow them.
  - A commented-out field (`%Q:60`) stays a comment on the way back; a wrapped field comment goes on
    with `+:` lines.
  - TIAMAT → ABC: a bar longer than the meter gets `[M:]`; one-note bars (`[d5]@2`) and children of
    unequal weight mark a group of bars; two notes at least a third apart can be a chord; a chord
    played once counts only at 2.5 frames a note or less.
- **No `M:` field:** the meter is the most common bar length (1/2 → 2/4, 3/4 → 6/8 when the bars split
  at 3/8), not 4/4. A first `M:` after some bars applies from there.
- **The standard's examples:** 21 blocks from §3.2–4.20, verbatim. Tables and syntax templates are
  left out, and `[DD]` duplicates `spec/4.17d`. Four do not reach a fixed point (recorded with reasons).
- **abcjs oracle:** a literal reading (no pickup moved) must give the same note sequence as abcjs's
  `setUpAudio`, top note per onset, ornaments and grace notes left out. Eight cases differ for reasons
  recorded in their `.opts.json`: abcjs does not play `P:`, `D.C.`/`D.S.` or `::|` three times, reads an
  `H:` continuation as music, and takes another of the standard's two readings of an end repeat with
  no start.
- **Staff preview:** a collapsible panel draws the selected tune with abcjs in the theme's ink.
