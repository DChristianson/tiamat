# Settings

Settings change how the notes after them play. Each one belongs to the channel it is written in,
except `tempo`, which sets the speed of both channels.

| Setting | Values | Default | Lasts until |
| --- | --- | --- | --- |
| `vol` | 0..15, `p0`, `p1` | 15 | the enclosing `[...]` closes |
| `bend` | 0..15, `p0`, `p1`: ±2 semitones, 8 is no bend | 8 | the enclosing `[...]` closes |
| `freq` | 0..15, `p0`, `p1`: ±12 semitones, 8 is no bend | 8 | the enclosing `[...]` closes |
| `env` (or `adsr`) | 0..15, `p0`, `p1`: an envelope preset, see [Envelopes](#envelopes) | 0 | changed, or a new program |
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

- At top level they have no effect on timing: in `[] c4` and `[env=1] c4`, c4 lasts 60 frames.
- Inside a cycle, a bare setting is free, but a nested cycle or alternator of settings gets a share of
  the time and does not use it. `[env=1 c4]` lasts 60 frames, `[[env=1] c4]` and `[<env=0 env=1> c4]`
  last 30.
- In an alternator a setting is a choice of its own, and a turn that takes no time:
  `<c4 env=1 d4>!6` plays c4 d4 c4 d4. To set something for one choice, use `<[env=1 c4] d4>`.

## Envelopes

`env` picks how loud a note is over time: its envelope. Each channel has its own, and a note keeps the
envelope it started with. `adsr` is an older name for the same setting.

| `env` | Preset | Sounds like |
| --- | --- | --- |
| 0 | decay | the default: a short rise, then a fall that fills the note |
| 1 | sustain | full volume until the note ends |
| 2 | organ | full volume, with a release of 3 frames |
| 3 | piano | a strike that fades over about 4 s |
| 4 | harp | a pluck that rings for about 2 s |
| 5 | bass harp | the same, ringing for about 4 s |
| 6 | pluck | a guitar-like pluck, under a second |
| 7 | mallet | a marimba-like strike, about half a second |
| 8 | bell | a strike that rings for several seconds |
| 9 | brass | a swell that settles a little below full |
| 10 | strings | a slow rise, then holds |
| 11 | flute | a quick rise, then holds |
| 12 | pad | a rise of about a second, a fall of about 2 s |
| 13 | lead | a sharp start that settles |
| 14, 15 | | the same as 0 |

- Decay fits its fall to the note's length, at any tempo. The others take the same time whatever the note:
  organ, brass, strings, flute, pad and lead hold for as long as the note, and the rest fade at their own pace,
  most of them for longer than a step at the default tempo, so the next note cuts them off, as on the instrument.
- A rest after a note releases it, as the preset says: organ, brass, strings, flute, pad and lead fade out;
  piano, harp, bass harp and pluck are damped, a quick fade; mallet and bell ring on as if there were no rest.
  Decay and sustain stop at once, as before.
- A slow rise doesn't finish on a short note: on sixteenths (15 frames), strings stop just short of full
  volume, and pad stays quiet.
- A drum cuts the envelope.
- Their times are in frames, so they don't change with `tempo`.
- From a paddle (`env=p0`), the preset is the paddle's value less 16 above 15.
- On Enkidu (the NES), the pulses and the noise play the levels as written. The triangle has no volume, so it
  sounds at full volume while the level is above 0: a preset only sets how long its notes last. The DMC channel
  plays only drums.

These are tested in `test/tmt/test_15_envelopes.tmt`, where the playback log has the envelope's level each frame
it changes.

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
