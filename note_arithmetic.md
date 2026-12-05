# Note arithmetic

TIAMAT does arithmetic on notes in **steps of the current scale**, not in semitones. In C major,
`c4+1` is d4 and `e4+1` is f4: one step up the scale, whether that step is a whole tone or a half
tone. Change the scale or the key and the same `+1` lands on a different note.

This page describes what the compiler and player do today. The examples were checked against the
host build (`tiamat_test`), and most of them are covered by `test/tmt/test_03_note_arithmetic.tmt`,
`test_06_tuning.tmt` and `test_07_last_note.tmt`. Note names are lowercase in programs, so they are
lowercase here too.

## Notes and numbers

There are two kinds of values.

A **note** has a name and an octave: `c4`, `f#3`, `as5`. The octave runs from 1 to 7, and a note with
no octave is in octave 4. `#` and `s` both mean sharp; there are no flats. Octave 0 is a rest.

A **number** from 0 to 15 is a count of scale steps. It has no octave of its own. Played by itself, a
number is a step up from the key, wrapped to stay within one octave:

```
0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15
; c4 d4 e4 f4 g4 a4 b4 c4 d4 e4 f4 g4 a4 b4 c4 d4
```

The key sets both the starting note and the octave. With `key=d`, `0 1 2` plays d4 e4 f#4. With
`key=f#6` it plays f#6 g#6 a#6.

Numbers above 15 are a compile error, and so is a negative number: `n-3` is subtraction, not the
number -3.

## Adding and subtracting steps

`+` and `-` move a note up or down the scale, carrying into the next octave:

| Write | Plays | |
| --- | --- | --- |
| `c4+1` | d4 | |
| `e4+1` | f4 | a half step, because that is the next note of C major |
| `b4+1` | c5 | crosses into octave 5 |
| `c5-1` | b4 | |
| `c4+7` | c5 | 7 steps is an octave in a seven-note scale |
| `c4+15` | d6 | two octaves and a step |

The order does not matter when one side is a number: `1+e5` and `e5+1` are both f5. Two numbers add
to a number (`2+1` is 3, which plays f4), and the result plays as a number does on its own.

Arithmetic stops at the ends of the range instead of wrapping: `b7+1` plays b7 and `c1-1` plays c1.

Do not add or subtract two notes. It compiles, but the result is not a musical interval: `e4-c4`
plays e4 and `e3+f4` plays a7.

## Wrapping within the octave: `%+` and `%-`

`%+` and `%-` move through the scale but stay in the same octave, wrapping around at the end:

| Write | Plays | Compare |
| --- | --- | --- |
| `b4%+1` | c4 | `b4+1` is c5 |
| `c5%-1` | b5 | `c5-1` is b4 |
| `c4%-1` | b4 | |
| `c4%+8`, `c4%+15` | d4 | 8 and 15 are each 1 more than a whole number of octaves |
| `c4%-8`, `c4%-15` | b4 | |

In a scale of N steps, `%+` works out the step as (step + count) mod N and keeps the octave.

## Semitones: `|+` and `|-`

`|+` and `|-` move a note by semitones, from 0 to 15 of them, ignoring the scale:

| Write | Plays |
| --- | --- |
| `c4\|+1` | c#4 |
| `e4\|+1` | f4 |
| `b4\|+1` | c5 |
| `c4\|-1` | b3 |
| `c4\|+12` | c5 |

Use them on notes, not on numbers.

## Octaves: `^`, `^+` and `^-`

| Write | Plays | |
| --- | --- | --- |
| `c5^1` | c1 | set the octave |
| `c4^+1` | c5 | shift up an octave |
| `c4^-1` | c3 | shift down an octave |
| `2^5` | e5 | a number with an octave becomes a note |
| `c5^0` | c1 | octaves below 1 become 1 |
| `c5^9`, `c7^+3` | c7 | octaves above 7 become 7 |
| `c2^-3` | c1 | |

## What goes on each side

The left side is a note, a number, `n` (the last note this channel played), `ch0` or `ch1` (the note
that channel is playing right now), or `ra` (a random note). The right side is a single value
of the same kinds:

```
n=c4 n+1 n+1 n+1         ; d4 e4 f4: n= sets the last note without playing it
c4 n+1 ~ n+1             ; c4 d4 ~ e4: a rest does not change n
<c+3 c+5>*5              ; arithmetic inside an alternator
```

```
ch0: [c3 d3 e3 f3 g3]
ch1: [ch0^-1]*5          ; channel 1 follows channel 0 an octave down
```

There must be no space around the operator (`n+1`, not `n + 1`), and each value takes one operator:
`c4+2+2` does not compile. The right side cannot be a cycle or an alternator, so `[c4 d4]+1` and
`n+<1 2 3>` are errors. Put the arithmetic inside instead: `<n+1 n+2 n+3>`.

`*`, `!` and `@` cannot follow arithmetic directly: `c4+1*2` reads as `c4+(1*2)`, and `ch0^-1*5` as
`ch0^-(1*5)`, and both are errors. Wrap the arithmetic in a cycle: `[c4+1]*2`, `[ch0^-1]*5`.

Arithmetic happens while the music plays, not when the program compiles, so `n`, `ch0` and `ra` see
the notes as they are played.

## Notes outside the scale

A note that is not in the current scale is held as the scale step below it plus a semitone.
Arithmetic moves the scale step and keeps the extra semitone:

| Settings | Write | Plays | Why |
| --- | --- | --- | --- |
| | `c#4+1` | d#4 | c#4 is c4 plus a semitone; c4+1 is d4 |
| `scale=1` (C minor) | `e4+1` | f#4 | e4 is d#4 plus a semitone; d#4+1 is f4 |
| `key=d` | `c4+1` | d4 | c4 is b3 plus a semitone in D major; b3+1 is c#4 |

Names like `b#4` and `e#4` are read as the notes they sound as, c5 and f4.

## Scales

`scale=` picks one of six scales. Each has a number of steps per octave (its modulus), which is what
`+7` or `%+` wraps on.

| `scale=` | Scale | Steps per octave | `0 1 2 3 4 5 6 7` from c |
| --- | --- | --- | --- |
| 0 | major (the default) | 7 | c d e f g a b c |
| 1 | minor | 7 | c d d# f g g# a# c |
| 2 | dorian | 7 | c d d# f g a a# c |
| 3 | phrygian | 7 | c c# d# f g g# a# c |
| 4 | chromatic | 12 | c c# d d# e f f# g |
| 5 | BASIC | 8 | c d e f g a b c5 |

The BASIC scale is a major scale with eight steps, so step 7 is the c above and step 8 wraps back to
the start. "Ring Tone" was first written for 2600 BASIC Programming, and "Ring Tone revisited"
(`test/tmt/example_04_ring_tone_revisited.tmt`) plays it with this scale:

```
n=c4
scale=5
[n%+5 n%-3 n n%-5]*2!4
```

## How a value is stored

Programs compile to events: a note is a semitone number from 1 (c1) to 84 (b7), 0 is a rest, and a
number 0-15 is one of the events 0x60-0x6F. When an operator runs, the player converts each side to
a packed byte relative to the current key and scale (`pitch_interval_from_event` in
`src/c/scales.c`), does the arithmetic, and converts the result back to a note
(`event_from_pitch_interval`).

The packed byte has three fields:

```
 7 6 5   4 3 2 1   0
 octave  step      sharp
```

- **octave**, bits 7-5: 1 to 7 for a note. 0 marks a number, which has no octave.
- **step**, bits 4-1: 0 to 15, the step of the scale counted from the key.
- **sharp**, bit 0: one semitone above the step, for notes outside the scale.

```c
value  = (octave << 5) | (step << 1) | sharp;   /* make_value */
octave = value >> 5;                            /* get_octave */
step   = (value >> 1) & 0x0f;                   /* get_degree */
sharp  = value & 1;                             /* get_sharp  */
```

`scale_add`, `scale_sub`, `scale_add_mod` and `scale_sub_mod` in `scales.c` do the step arithmetic,
carrying into the octave field (or not, for the `%` forms) by the scale's modulus from
`SCALE_MODULUS`. The octave and sharp fields of the result are the two inputs ORed together, which is
why adding a number to a note keeps the note's octave and sharp, and why adding two notes gives
nonsense. `scale_add_octave`, `scale_sub_octave` and `scale_set_octave` do `^+`, `^-` and `^`.
