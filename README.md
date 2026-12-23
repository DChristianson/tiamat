# TIAMAT

TIAMAT is a tiny pattern language for making music on the Atari 2600 and 7800 sound chip (the TIA),
inspired by [Strudel](https://strudel.cc/) and [Tidal Cycles](https://tidalcycles.org/). You type
patterns into an editor on the console, the cartridge compiles them in the background, and the new
patterns take over without stopping the music.

**Try it in your browser:** <https://dchristianson.github.io/tiamat/>. The site runs the 7800 editor
in an emulator, lets you try the 2600 demo ROMs, and has every ROM to download for a real console or
another emulator.

```
; Korobeiniki, first phrase
[e5 [b4 c5] d5 [c5 b4]]
[a4 [a4 c5] e5 [d5 c5]]
```

## Builds

| ROM | What it is |
| --- | --- |
| `tiamat.a78` | The full editor and player for the Atari 7800: two channels, KeyPortari keyboard, two paddles |
| `tiamat_elf.a26` | The editor for the Atari 2600, as an ELF cartridge (ARM) |
| `*.a26` | 2600 demos and test ROMs: the original TIAMAT player, a key tester, note and portamento tests |

## The language

A program is a sequence of events. Each line of the editor plays one after the other, and the program
loops.

This is a summary; [reference.md](reference.md) is the full language reference.

### Notes, drums and rests

| Write | Plays |
| --- | --- |
| `c4`, `f#3`, `fs3`... | A note: name, optional sharp (`#` or `s`), octave 1-7. No octave means octave 4 |
| `kd` or `bd`, `sn` or `sd`, `hh`, `cr`, `rd` | Kick, snare, hi-hat, crash, ride |
| `~` | A rest |
| `0` to `15` | A step of the current scale up from the key, within one octave (see below) |
| `n` | The last note played on this channel |
| `ra` | A random note |

### Patterns

| Write | Meaning |
| --- | --- |
| `[a b c]` | A cycle: its events share the time of one event |
| `<a b c>` | An alternator: plays the next one of its events each time through |
| `<? a b c>` | Plays one of its events at random |
| `x*3` | Plays `x` three times in the time of one |
| `x!3` | Plays `x` three times, each taking a full step |
| `x@3` | Stretches `x` to three steps |
| `x?` | Plays `x` half of the time |

```
[bd <sn hh>]*4          ; kick on every beat, snare and hi-hat taking turns
[<[bd bd]!3 [~ sn bd!2]>] ; a cycle inside an alternator
```

Counts and other numbers run from 0 to 15, and a cycle repeats at most 127 times.

### Channels

`ch0:` and `ch1:` send what follows to a channel. A channel's name also reads the note it is playing:

```
ch0: [c3 d3 e3 f3 g3]
ch1: [ch0^-1]*5         ; follow channel 0 an octave down
```

### Note arithmetic

| Write | Meaning |
| --- | --- |
| `n+2`, `c4-1` | Up or down two steps of the scale |
| `n%+2`, `n%-2` | The same, wrapping within the octave |
| `c4\|+1`, `c4\|-1` | Up or down a semitone |
| `c4^5`, `c4^+1`, `c4^-1` | Set the octave, or shift it up or down |

There must be no space between an operator and the value after it: `n+1`, not `n + 1`. See
[note_arithmetic.md](note_arithmetic.md) for how scale steps work.

### Settings

`key=f#`, `scale=1` (0 major, 1 minor, 2 dorian, 3 phrygian, 4 chromatic, 5 BASIC), `vol=8`,
`bend=4`, `freq=12`, `env=4` (a harp), `tempo=4` (half speed, for both channels), and paddles as values (`vol=p0`, `c4|~p1`). See
[settings.md](settings.md) for what each one does and how long it lasts.

### Comments

`;` starts a comment that runs to the end of the line.

## Using the editor

On the 7800, type with a KeyPortari keyboard (the browser version uses your keyboard). Escape starts
a command:

| Keys | Does |
| --- | --- |
| Esc U | Compile the program; it takes over at the end of the current loop |
| Esc P | Play or pause |
| Esc I | Switch between insert (the default) and overwrite |
| Esc L 0-9 | Load an example program (stops playback) |
| Esc D D | Delete the current line |
| Esc C C | Clear the editor |
| Esc R | Redraw the screen |

## Building

The core is portable C in `src/c/`, compiled for three targets: the host (for tests), the 7800
(6502, with [cc65](https://cc65.github.io/)) and the 2600 ELF cartridge (ARM, with
`arm-none-eabi-gcc`). The 2600 demos are assembled with [dasm](https://dasm-assembler.github.io/) or
cc65's `ca65`.

```
make check-tools   # show which tools were found
make build         # every library, ROM and test
make test-golden   # unit tests, script tests and the golden-file regression suite
make site          # the web site, into build/site/
```

The tools are found on `PATH`. Put other locations in a `local.mk` (see `local.mk.example`). The 7800
build needs a git build of cc65; the V2.19 release has no `atari7800` target.

Golden tests live in `test/tmt/` (programs) and `test/golden/` (expected compiler and playback
output). [CLAUDE.md](CLAUDE.md) describes the layout of the code in more detail, and
[scripts/README.md](scripts/README.md) the helper scripts.

## License

TIAMAT is released under the [MIT License](LICENSE). It includes and links to third-party code under
its own licenses; see [THIRD_PARTY.md](THIRD_PARTY.md).
