# TIAMAT language reference

This is the reference for the language as the compiler in `src/c/tiamat.c` implements it. Every
example here compiles and plays as described; most come from the golden tests in `test/tmt/` or the
example programs. [settings.md](settings.md) covers `vol`, `bend`, `freq` and `env` in detail, and
[note_arithmetic.md](note_arithmetic.md) covers scale steps and the arithmetic operators.

Strudel and Tidal Cycles syntax that TIAMAT does not have yet is listed at the end.

## Programs

A program is a sequence of events separated by spaces. Line breaks count as spaces, so a program
can be laid out however reads best. The program loops when it reaches the end.

Each event at the top level lasts 60 frames, one second on an NTSC console. A cycle (`[...]`) also
lasts 60 frames, and divides them among its events. `tempo=` changes the length of a step (see
Settings).

```
c4 d4                    ; c4 for 60 frames, then d4 for 60
[c4 d4]                  ; c4 for 30 frames, then d4 for 30
```

`;` starts a comment that runs to the end of the line.

Everything is lowercase: `C4` is not a note. A word the compiler does not know plays as a rest.

## Events

| Write | Plays |
| --- | --- |
| `c4`, `f#3`, `fs3` | A note: a letter `a`-`g`, an optional sharp (`#` or `s`), an octave 1-7. No flats |
| `c` | A note with no octave is in octave 4 |
| `c0` | Octave 0 is a rest |
| `kd` or `bd`, `sn` or `sd`, `hh`, `cr`, `rd` | Kick, snare, hi-hat, crash, ride |
| `~` | A rest |
| `0` to `15` | A step of the current scale up from the key, within one octave |
| `n` | The last note this channel played. Rests do not change it |
| `ra` | A random note |
| `ch0`, `ch1` | The note that channel is playing right now |

```
key=d
0 1 2 7                  ; d4 e4 f#4 d4
n=e2 n+1 n+1 n-1 n-1     ; f2 g2 f2 e2: n= sets n without playing anything
```

Notes run from c1 to b7. A name past b7, like `c8` or `b#7`, plays as a rest.

## Patterns

### Cycles: `[...]`

The events in a cycle share its time equally. Cycles nest, and a cycle inside a cycle shares its
parent's share.

```
[c4 d4 e4]               ; 20 frames each
[e5 [b4 c5] d5 [c5 b4]]  ; e5 15 frames, b4 and c5 about 7 each, d5 15, ...
```

The first line of Korobeiniki (`test/tmt/example_00_korobeiniki.tmt`) is the second example.

### Alternators: `<...>`

An alternator plays one of its events each time it is reached, taking turns in order. It takes the
time of one event.

```
<c4 d4>!4                ; c4 d4 c4 d4
[c4 <d4 e4>]!2           ; c4 d4 c4 e4
```

`<?...>` picks one of its events at random each time:

```
<?c4 d4 e4>!10
```

### Operators

The operators go straight after the event they change, with no space before the number.

| Write | Meaning | Example | Plays |
| --- | --- | --- | --- |
| `x*n` | Play `x` n times in the time of one | `c4*3` | c4 c4 c4, 20 frames each |
| `x!n` | Play `x` n times, each taking a full step | `c4!3` | c4 c4 c4, 60 frames each |
| `x@n` | Stretch `x` to n steps | `[c4@3 d4]` | c4 for 45 frames, d4 for 15 |
| `x?` | Skip `x` at random, about half of the time | `[c4? d4? e4? f4?]!8` | |

They work on cycles and alternators as well as single events, and they combine:

```
[c4 d4]*2                ; c4 d4 c4 d4 in 60 frames
[c4 d4]!2                ; c4 d4 c4 d4 in 120 frames
[bd <sn hh>]*4           ; kick on every beat, snare and hi-hat taking turns
c4*2!2                   ; c4 four times, 30 frames each
c!8?                     ; eight c4s, each one skipped at random
```

A count runs from 1 to 15. `*0`, `!0` and `@0` are errors, and so is a cycle that would repeat more
than 127 times in all, like `[c4 d4]*15*8`. To repeat more than 15 times, nest:
`[[c4 d4 e4 f4]*8]*2` plays the cycle sixteen times in one step.

## Channels

The 7800 and 2600 have two sound channels. `ch0:` and `ch1:` send what follows to a channel, until the
next channel label. A program with no label plays on channel 0. Enkidu, the NES build, has five:
`ch0:` to `ch4:`. A channel the platform doesn't have, as a label or as a note (`ch2:` or `ch2` on
the 7800), is an error.

```
ch0: [d!4 f e d c]
ch1: [bd*4]
```

A channel that finishes first rests until the other one finishes and the program loops. Each
channel has its own `n`, and `ch0` and `ch1` read the note a channel is playing:

```
ch0:
[c3 d3 e3 f3 g3]
ch1:
[ch0+3 ch0+5 ch0 ch0+5 ch0+3]
```

The Amen break (`test/tmt/example_06_amen_break.tmt`) uses both channels for drums:

```
ch0:
[
 <[bd bd]!3 [~ sd bd!2]>
 [sd@3 sd] <[~ sd bd!2]!2 [~ sd bd@2]!2>
 <[sd@3 sd] [sd@3 sd] [~ sd] [~ sd]>
]
ch1:
[rd!5 <rd@3 cr> rd!2]
```

## Note arithmetic

Numbers count steps of the current scale, so arithmetic follows the scale. See
[note_arithmetic.md](note_arithmetic.md) for the details.

| Write | Meaning | Example | Plays |
| --- | --- | --- | --- |
| `+`, `-` | Up or down that many scale steps | `b4+1` | c5 |
| `%+`, `%-` | The same, wrapping within the octave | `b4%+1` | c4 |
| `\|+`, `\|-` | Up or down that many semitones | `c4\|+1` | c#4 |
| `^` | Set the octave | `c5^1` | c1 |
| `^+`, `^-` | Shift the octave | `c4^-1` | c3 |

Write the operator and its value with no spaces (`n+1`, not `n + 1`), and use one operator per event.
The value on the right is a single number, note, `n`, `ch0`, `ch1` or `ra`, not a pattern:
`<n+1 n+2>` works, `n+<1 2>` does not. Put a cycle around arithmetic before repeating it:
`[ch0^-1]*5`, since `ch0^-1*5` reads as `ch0^-(1*5)`.

"Ring Tone revisited" (`test/tmt/example_04_ring_tone_revisited.tmt`) builds a whole tune from
arithmetic on `n`:

```
n=c4
scale=5
[n%+5 n%-3 n n%-5]*2!4
```

## Settings

A setting is `name=value`, with no spaces. Settings take no time. See [settings.md](settings.md) for
how long each one lasts.

| Setting | Values | Does |
| --- | --- | --- |
| `key=` | a note, like `d` or `f#6` | Where step 0 is, and the octave numbers play in. Default c4 |
| `scale=` | 0 major, 1 minor, 2 dorian, 3 phrygian, 4 chromatic, 5 BASIC | Which notes the steps land on. Default 0 |
| `tuning=` | 0 ring, 1 flat | How the player approximates pitches the TIA cannot play exactly. Default 0; see [ring_tuning.md](ring_tuning.md) |
| `vol=` | 0-15, `p0`, `p1` | Volume. Default 15 |
| `bend=` | 0-15, `p0`, `p1` | Bend up to 2 semitones either way; 8 is no bend |
| `freq=` | 0-15, `p0`, `p1` | Bend up to 12 semitones either way; 8 is no bend |
| `env=` | 0-15, `p0`, `p1` | An envelope preset: 0 decays (the default), 1 sustains, 2 organ, 3 piano, 4 harp, 5 bass harp, 6 pluck, 7 mallet, 8 bell, 9 brass, 10 strings, 11 flute, 12 pad, 13 lead. `adsr=` is an older name for it. See [settings.md](settings.md#envelopes) |
| `n=` | a note | Sets the last note without playing it |
| `tempo=` | 1-15 | Speed of both channels: a step lasts 60 × 8 / tempo frames. Default 8 (60 frames) |

`p0` and `p1` read the paddles, and stay live while a note plays. `|~` and `||~` bend a single note:

```
env=1
vol=p1
[c4||~p0]@8              ; a theremin: paddle 0 bends, paddle 1 sets the volume
```

## Grammar

```
program    := item*
item       := channel | setting | event
channel    := 'ch0:' | 'ch1:'                  ; up to 'ch4:' on the NES
setting    := name '=' value
event      := term (arith | bend)? suffix*
term       := note | number | drum | '~' | 'n' | 'ra' | 'ch0' | 'ch1'
            | '[' item* ']' | '<' item* '>' | '<?' item* '>'
arith      := ('+' | '-' | '%+' | '%-' | '|+' | '|-' | '^' | '^+' | '^-') value
bend       := ('|~' | '||~') (number | 'p0' | 'p1')
suffix     := '*' number | '!' number | '@' number | '?'
value      := note | number | 'n' | 'ra' | 'ch0' | 'ch1' | 'p0' | 'p1'
note       := [a-g] ('#' | 's')? [0-7]?
number     := 0..15
drum       := 'kd' | 'bd' | 'sn' | 'sd' | 'hh' | 'cr' | 'rd'
name       := 'key' | 'scale' | 'tuning' | 'vol' | 'bend' | 'freq' | 'env' | 'adsr' | 'n' | 'tempo'
```

Items are separated by whitespace. An operator and the value after it take no space between them.

## Limits and errors

| Limit | Value |
| --- | --- |
| Numbers and counts | 0-15 (counts 1-15) |
| Total repeats of a cycle | 127 |
| Nesting of `[...]` and `<...>` | 8 deep |
| Compiled program | 512 bytes |
| 7800 editor | 40 columns by 24 rows |

The compiler stops at the first error and reports it with its position:

| Error | Example |
| --- | --- |
| unexpected operator | `n + 1`, `c4+2+2`, `n+<1 2>`, `bend=-5`, `c4+1\|~p0` |
| unsupported operator | `[c4 d4` (a cycle left open) |
| unmatched close | `c4]` |
| number out of range | `16`, `c4*0`, `[c4 d4]*15*8` |
| channel used twice | `ch0: c4 ch0: e4`, `key=d4 ch0: c4` (anything before the first label is channel 0) |
| channel assignment out of bounds | `ch2: c4` or `[ch2 c4]` on the 7800 and 2600, which have only `ch0` and `ch1` |
| cycle stack overflow, operator stack overflow, parse tree overflow | nesting or a line too deep for the compiler |
| program too large | more than 512 bytes of compiled code |

## Not implemented

The early design borrowed more from [Strudel](https://strudel.cc/) than the compiler has so far.
None of these compile today:

| Idea | Strudel | Notes |
| --- | --- | --- |
| Stacks: play patterns at once | `[c4, e4, g4]` | The TIA has two channels; use `ch0:` and `ch1:` |
| Random choice between events | `c4 \| e4` | Use `<?c4 e4>` |
| Slow down | `x/2` | Use `x@2` |
| Arithmetic on a pattern | `n.add("<0 3 4 0>")`, `n+<5 -3 0 -5>` | Put the arithmetic inside: `<n+5 n-3 n n-5>` |
| Named patterns | `let a = [c4 e4]` | |
| Functions | `.scale("C:minor")`, `.adsr(.1,.1,.5,.2)` | Use the `scale=` setting, and an `env=` preset |
| Fractions and negative numbers | `-3`, `0.5` | Numbers are whole, 0-15 |
| Flats | `bb3`, `eb4` | Write `a#3`, `d#4` |
