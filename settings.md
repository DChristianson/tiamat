# Settings

Settings change how the notes after them play. Each one belongs to the channel it is written in,
except `tempo`, which sets the speed of both channels.

| Setting | Values | Default | Lasts until |
| --- | --- | --- | --- |
| `vol` | 0..15, `p0`, `p1` | 15 | the enclosing `[...]` closes |
| `bend` | 0..15, `p0`, `p1`: ±2 semitones, 8 is no bend | 8 | the enclosing `[...]` closes |
| `freq` | 0..15, `p0`, `p1`: ±12 semitones, 8 is no bend | 8 | the enclosing `[...]` closes |
| `adsr` | 0 decay, 1 sustain | 0 | changed, or a new program |
| `key`, `scale`, `tuning` | | | changed, even by the next program |
| `tempo` | 1..15: a step lasts 60 × 8 / tempo frames; 0 plays as 1 | 8 | changed, or a new program |

- A negative number, as in `bend=-5` or `c4|~-5`, is a compile error. So is arithmetic: `bend=5+1`.
- A number above 15 is a compile error, here and everywhere else (`*16`, `!20`). So are `*0`, `!0` and `@0`,
  and a cycle that would repeat more than 127 times (`[c4 d4]*15*8`).
- A paddle (`p0`, `p1`) stays live while a note plays.
- `bend` and `freq` add together.
- `c4|~p0` (±2) and `c4||~p0` (±12) bend one note. They replace `bend` and `freq` for that note, and
  the next note goes back to the settings. `|~8` plays a note unbent.
- `[c4 d4]||~p0` does not compile. Use `[freq=p0 c4 d4]`.

## Scope of vol, bend and freq

- Nested cycles inherit the outer settings, which return when the inner cycle closes.
- Repeats of a cycle are one scope: in `[c4 vol=4 d4]!2` the second c4 plays at volume 4.
- `<...>` is not a scope. In `[<vol=4 vol=8> c4]!4` the alternator sets the cycle around it.
- Set outside any `[...]`, they last until changed or a new program, including when the program loops.
- A setting at the end of a cycle, or in a cycle with no notes, has no effect: `[vol=4] c4`.

## Time

Settings take no time, and neither does a cycle or alternator with no notes or rests in it.

- At top level they have no effect on timing: in `[] c4` and `[adsr=1] c4`, c4 lasts 60 frames.
- Inside a cycle, a bare setting is free, but a nested cycle or alternator of settings gets a share of
  the time and does not use it. `[adsr=1 c4]` lasts 60 frames, `[[adsr=1] c4]` and `[<adsr=0 adsr=1> c4]`
  last 30.
- In an alternator a setting is a choice of its own, and a turn that takes no time:
  `<c4 adsr=1 d4>!6` plays c4 d4 c4 d4. To set something for one choice, use `<[adsr=1 c4] d4>`.

## Tempo

`tempo` scales the clock both channels play by, so they stay together whichever channel sets it.
`tempo=8` is the default, 60 frames a step; `tempo=4` is half speed (120 frames), `tempo=12` gives 40
and `tempo=15`, the fastest, 32. It takes effect at the point in the music where it is written, and
`[...]` does not scope it: in `[tempo=12 c4 d4] e4` the e4 plays at tempo 12 as well. The player
lengthens the decay of notes at slow tempos so they last as long as the note.

`tempo` shares its compiled code with `ra`, which can only be read: as a value (`c4 tempo`) it is a
random note, and `ra=` sets the tempo.

These are tested in `test/tmt/test_10_paddle_input.tmt`, `test_11_cycle_settings.tmt`,
`test_12_channel_controls.tmt` and `test_13_tempo.tmt`.
