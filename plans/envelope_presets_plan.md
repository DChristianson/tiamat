# Envelope presets: `env=`, a data-driven envelope for the ELF and 7800 drivers (plan)

Status (Dec 2026): phases 0 to 4 are done (branch `envelope-presets`): `env=`, the presets in the core, the ELF and
7800 drivers, `make test-env`, and the documentation. Phase 5, Enkidu, is done (PR #61), and the
harp and strings examples are in: the plan is complete. Where the build differs
from sections 4, 5 and 7, the "As built" section below says so and wins. This plan covers TIAMAT ELF
(`src/a26_elf/`) and TIAMAT 7800 (`src/a78/`). Enkidu (`src/nes/`) needs the same change and follows them (section 8).

## Summary

- **Today there is one envelope, which can only decay or hold.** `BASIC_ADSR` (22 levels) is pasted into three
  drivers and kept in step by hand. Its first 4 entries play one per frame; the next 12 are stretched by
  `channel_decay_shift` so they fill the note. `adsr=1` sets the shift to 8, which freezes the envelope at level 15.
  There is no sustain level below 15 and no release: a rest silences the channel at once.
- **Proposal: one table of 16 presets, 16 bytes each, that drives everything.** Each row's header byte gives the
  sustain point and the release rate. Each step byte gives a level and a duration code. Sustain, release, slow
  attacks, a clock-time decay (harp, piano, bell) and the current stretched decay all come from the data. The driver
  becomes a small walker over the row.
- **The setting becomes `env=`, and `adsr=` stays as a synonym** (decided Dec 2026). The table is a step envelope
  with sustain and release points. It can make any ADSR shape, and shapes ADSR can't, such as the harp's two-stage
  decay or a brass overshoot, so "envelope" is the accurate name. Existing programs keep working.
- **`env=0` and `env=1` sound exactly as `adsr=0` and `adsr=1` do now.** Rows 0 and 1 reproduce today's levels frame
  for frame, and their rests still cut. `env=2` and up become new presets, including a harp.
- **Three things stay in code:** the stretch-to-note shift, which the core still computes per note; the rest that
  starts a release; and the rule for a rest that comes before the sustain point.

## As built (Dec 2026)

- **The table is C, not JSON.** The note, rest and drum handling moved into `update_channels`
  (`envelope_note`, `envelope_rest`, `envelope_cut` in `src/c/envelope.c`), so the drivers only step the
  envelope once a frame. That puts the table, `envelopes`, in `libtiamat`, where the 6502 drivers import it like
  any C symbol (`_envelopes`). It is written once, with `F<n>` and `HEADER()` macros, so no generator or JSON is
  needed. `envelope_test` checks its shape.
- **The state** per channel is `env_row`, `env_pos`, `env_left`, `env_hold` (the sustain step while the note is on),
  `env_rel` (frames a step while releasing at a set rate), `env_stretch` (`1 << channel_decay_shift`), `env_note`
  and `env_gate`. The step reads only the first six, so the 6502 step (`src/a78/envelope_step.inc`) is about 40
  instructions with no shifts loop. On the 7800 the state is in the `TIAMAT` segment (RAM3).
- **A rest releases from the level heard.** In a preset with a sustain step, a rest goes to the first release step
  (after the sustain step) at or below the level last heard, instead of jumping to the sustain step: the first
  version did, and a rest in the strings' attack jumped from 9 up to 13. So a held organ releases 8, 3, 0, with no
  extra frame at 15. Presets without a sustain step keep their place and only shorten the step to the release rate.
- **The 7800's ROM** had room after one change: `AUDIO_DATA` now comes before `DATA`'s initial values in
  `tiamat.cfg`, which saved 245 bytes of alignment padding. 129 bytes were left, before the 6502 events (below).
- **Enkidu plays the presets (phase 5).** `ENVELOPE_PRESETS` is gone: every platform plays them. Enkidu takes the
  7800's 6502 as is, `ENVELOPE_EVENTS_ASM=1`, with the events in `src/nes/envelope.s` and the step included by its
  driver, both in the fixed `$F000` area, which had about 860 bytes free (the earlier count below missed it). The
  table stays in `RODATA`. The driver's `envelope_tick`, called by `main.c` after each `update_channels`, steps
  ch0-ch3 into `env_level`, so times hold at 50 Hz (section 8); a rest plays `env_note` while `env_pos < ENV_END`.
  Afterward: about 150 bytes free in the C area ($8000-$EFFF), about 530 in the fixed area, 54 of internal RAM.
- **The 7800's events are 6502 too** (`src/a78/envelope_event.inc`, with the C entry points in `envelope_event.s`;
  `ENVELOPE_EVENTS_ASM=1` in `src/a78/config.mk` leaves the C copies out of `envelope.c`). cc65 made 756 bytes of
  `envelope_note`, `envelope_rest` and `envelope_cut`; the 6502 is 284 (267, plus 17 of C entry points), which
  leaves the 7800 641 bytes of ROM (was 129); `CODE` can grow 19 bytes before `RODATA`'s page alignment costs 256 of them. The include uses no 7800 symbols, so Enkidu can take it as is.
- **`make test-env`** runs the 6502 events as well as the step: `envelope_test --envtest` writes a script of events
  (a rest at every frame of every preset's attack, every 5th past 10 frames, with the next note in the release,
  then random notes, rests and cuts, about 17,400 frames in all, filling the 4K ROM), the table and the C levels, and after each event a hash
  of the C state, which the ROM checks against its own (and plays 15 from a mismatch). It runs on channel 1, so a
  store that misses `,x` fails. The C it compares with is a copy of `envelope.c` built inside `envelope.test.c`,
  whose rows 14 and 15 (unused by `env=`) are test rows with a sustain step and a set release rate, a path no
  preset takes yet.
- **What this means for Enkidu.** With the C, the presets cost about 1,140 bytes of ROM on the NES (756 of events,
  272 of tables, 36 in `tiamat.c`, about 73 for a 6502 step), against about 490 free in its fixed code area. With
  the 6502 events it is about 665 (284 + 272 + 36 + 73): still about 175 over. Dropping rows 14 and 15 saves 32;
  the rest has to come from moving the table (272) out of the fixed area, next to the driver at `$F000` if there
  is room, or freeing code elsewhere.

## 1. What exists today

| Piece | Where |
|---|---|
| Constants `ADSR_ATTACK_TICKS` (4), `ADSR_DECAY_TICKS` (12), `ADSR_DECAY`, `ADSR_SUSTAIN`, `ADSR_SUSTAIN_SHIFT` (8) | `src/c/tiamat.h:216-227` |
| Per-note decay shift: `decay_shift()` / `DECAY_LIMIT`, plus a tempo adjustment and the `ADSR_SUSTAIN` case | `src/c/tiamat.c:1397`, `src/c/tiamat.c:1782` |
| ELF: `BASIC_ADSR`, `adsr_index()`, used in `update_audio()` | `src/a26_elf/audio_driver.c:377`, `:394`, `:473` |
| 7800: `BASIC_ADSR`, `_tm_adsr_index`, used in `_tm_adsr_0`/`_tm_adsr_1` | `src/a78/audio_driver.s:926`, `:324`, `:174`, `:196` |
| NES: `adsr` table and `envelope` proc | `src/nes/audio_driver.s:75`, `:441` |
| Rests: the core sets `channel_note = 0`; the drivers write AUDV 0 | `src/c/tiamat.c:1763`, `_tm_play_rest_0/1` |

The setting is read by `eval_var`, so `adsr=` already accepts 0–15 and the paddles (`adsr=p0`, 0–31). Today
every value except 1 decays. No test or example uses a value other than 0 or 1.

## 2. The table

There are 16 rows of 16 bytes, so 256 bytes, one page, aligned like the 7800's other `AUDIO_DATA` tables. The row is
`env & 15`; masking keeps paddle values in range.

**Byte 0, the header: `SSSS RRRR`**

- `S` is the sustain point: the step (1–15) that holds while the note is on, or 0 for none. The sustain level is
  that step's level, so sustain lives in the table and no separate table is needed. A header table indexed by
  preset would hold the same byte; keeping it in the row means one table, one index and one page.
- `R` is the release when a rest ends the note:
  - 0 cuts at once, as now.
  - 1–14 plays each remaining step for `DUR[R]` frames.
  - 15 plays the remaining steps at their own durations ("let ring").

**Bytes 1–15, the steps: `DDDD LLLL`**

- `L` is the level, 0–15, before `vol` scales it. Today's high nibble is unused.
- `D` is the step's duration code, looked up in `DUR`:

| D | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| frames | 1 | 2 | 3 | 4 | 6 | 8 | 12 | 16 | 24 | 32 | 48 | 64 | 96 | 128 | 192 | 2^`decay_shift` (stretched) |

Past step 15 the level is 0. The steps run in 1.5x ratios, so durations from one frame to about 3 s per step need
no multiply. `DUR[15]` stays at most 128, since the core caps the shift at 7.

AUDV is close to linear in amplitude, so decays fall geometrically (about 0.82 per step), not by 1 each step.

## 3. The presets

Steps are written as level/frames, with the sustain step in **bold**. "Stretched" steps use D=15. At 60 Hz, a
frame is 16.7 ms. Values are typical synth starting points converted to frames, to be tuned by ear on hardware.

| # | Preset | Header | Steps | Row (hex, header first, then $00) |
|---|---|---|---|---|
| 0 | Decay (today's `adsr=0`) | S=0, R=cut | 5/1 10/1 15/2, stretched 15 12 12 12 8 7 6 5 4 3 2 1 | `00 05 0A 1F FF FC FC FC F8 F7 F6 F5 F4 F3 F2 F1` |
| 1 | Sustain (today's `adsr=1`) | S=3, R=cut | 5/1 10/1 **15** | `30 05 0A 0F` |
| 2 | Organ | S=1, R=own | **15**, release 8/1 3/1 | `1F 0F 08 03` |
| 3 | Piano | S=0, R=2 f (damper) | 15/2 13/3 12/4 11/6 10/8 9/12 8/12 7/16 6/16 5/24 4/24 3/32 2/32 1/48 (about 4 s) | `01 1F 2D 3C 4B 5A 69 68 77 76 85 84 93 92 A1` |
| 4 | Harp | S=0, R=4 f (damped, about 0.7 s) | pluck 15/1 14/1 13/1 12/1, ring 11/8 9/8 7/8 6/8 5/12 4/12 3/16 2/24 1/32 (about 2.2 s) | `03 0F 0E 0D 0C 5B 59 57 56 65 64 73 82 91` |
| 5 | Harp, bass strings | S=0, R=4 f | as row 4, ring durations doubled (about 4.3 s) | `03 0F 0E 0D 0C 7B 79 77 76 85 84 93 A2 B1` |
| 6 | Pluck / guitar | S=0, R=2 f | 15/1 13/2 11/3 9/4 7/4 6/4 5/4 4/4 3/4 2/6 1/6 (about 0.7 s) | `01 0F 1D 2B 39 37 36 35 34 33 42 41` |
| 7 | Mallet / marimba | S=0, R=own (rings) | 15/1 12/1 10/2 8/3 6/4 5/4 4/4 3/4 2/6 1/6 (about 0.6 s) | `0F 0F 0C 1A 28 36 35 34 33 42 41` |
| 8 | Bell / vibes | S=0, R=own | 15/1 13/2 12/6 11/12 10/16 9/16 8/24 7/24 6/32 5/32 4/48 3/48 2/64 1/96 | `0F 0F 1D 4C 6B 7A 79 88 87 96 95 A4 A3 B2 C1` |
| 9 | Brass | S=8, R=own | 6/1 10/1 13/1 15/2 14/2 13/2 12/3 **11**, release 8/2 5/2 3/2 1/2 | `8F 06 0A 0D 1F 1E 1D 2C 0B 18 15 13 11` |
| 10 | Bowed strings | S=8, R=own | 3/3 6/3 9/3 11/3 13/3 15/6 14/12 **13**, release 11/4 9/4 7/4 5/4 3/4 1/4 | `8F 23 26 29 2B 2D 4F 6E 0D 3B 39 37 35 33 31` |
| 11 | Flute / woodwind | S=7, R=own | 4/1 8/1 11/1 14/1 15/2 13/2 **12**, release 8/2 4/2 1/2 | `7F 04 08 0B 0E 1F 1D 0C 18 14 11` |
| 12 | Pad | S=10, R=own | 1/8 3/8 5/8 7/8 9/8 11/8 13/8 15/12 13/48 **12**, release 9/24 6/24 4/24 2/24 1/24 (about 2 s) | `AF 51 53 55 57 59 5B 5D 6F AD 0C 89 86 84 82 81` |
| 13 | Lead | S=5, R=own | 15/2 14/3 13/3 12/4 **11**, release 7/2 3/2 1/2 | `5F 1F 2E 2D 3C 0B 17 13 11` |
| 14, 15 | (spare) | copies of row 0 | | |

**Rows 0 and 1 match today's output:**
- Row 0 plays 5, 10, then 15 for 2 frames, which are today's indexes 0–3. Its 12 stretched steps are today's
  indexes 4–15.
- Row 1 plays 5, 10, then holds 15, as `adsr=1` does now.

**Harp.** A harp note is an almost instant pluck, a quick drop of a few dB (the finger and string transient), then a
long exponential ring that lasts until the string is damped:
- The ring is in fixed frame counts, not stretched, so fast notes stay bright and the next pluck cuts them, as on
  the instrument.
- With R=4 frames, a rest damps the string. An undamped harp is the same row with header `0F`.
- A row cannot depend on pitch, so bass strings, which ring longer, get their own row (5).

**Short notes.** Slow attacks don't finish on short notes. The pad's 1.1 s attack never peaks on a 60-frame step,
and the strings' 15-frame attack doesn't finish on sixteenths. That is realistic, but the reference should say it.

## 4. The walker

Each channel needs `env_pos` (0–16), `env_left` (frames left in this step) and a gate bit. That is 2 bytes plus a
bit per channel. The release also needs the pitch, because the core sets `channel_note = 0` on a rest; the driver
keeps a copy, `env_note`.

```c
/* DUR[] as in section 2; dur(b) = (b >> 4) == 15 ? 1 << channel_decay_shift[ch] : DUR[b >> 4] */

note starts (channel_ticks == 0, note != 0):
    row = ENVELOPES + 16 * (channel_env[ch] & 15);  pos = 1;  left = dur(row[1]);  gate = 1;  env_note = note;

rest starts (gate == 1, note == 0):
    R = row[0] & 15;  S = row[0] >> 4;
    if (R == 0) pos = 16;                                   /* cut: today's behavior */
    else { gate = 0;  if (S && pos < S) pos = S;  left = (R == 15) ? dur(row[pos]) : DUR[R]; }

every frame:
    level = pos <= 15 ? row[pos] & 15 : 0;                  /* then scale_volume, as now */
    if (pos <= 15 && !(gate && pos == S) && --left == 0) {
        pos++;
        if (pos <= 15) left = (gate || R == 15) ? dur(row[pos]) : DUR[R];
    }
```

Notes on the walker:
- **The gate edge, not `note == 0`, starts the release.** A stopped channel also has `note == 0` every frame, and
  re-running the release jump each frame would reset `left`, so the release would never advance.
- **A rest before the sustain point jumps to it.** Without the jump, a rest during an attack would keep climbing
  before it falls. The jump can step the level by a little, as from mid-attack 9 to a sustain of 11.
- **While releasing, the driver plays `env_note`** through the same tuning and bend path as a note. Drums
  (`note >= ILT_SAMPLE_RANGE_START`) don't use the envelope and are unchanged.
- **`channel_ticks` keeps its other job,** stepping through drum samples. Its envelope role goes away.
- **One timing change for row 0.** Today `channel_ticks` stops at 255, so a note longer than 255 frames stops
  decaying at frame 255. The walker keeps going. Only very long notes at slow tempos are affected, and no golden
  logs levels, so the plan accepts the change; section 9 lists the alternative.

## 5. Core (`src/c/`)

- **Parser:** `parse_token` recognizes setting names by their first two letters (`tiamat.c:537`). Add
  `c == 'e' && token[1] == 'n'` next to `a` `d`, and have both return the same token, so `env=` and `adsr=` compile
  to identical code. No other keyword starts with `en`. Today `env` falls through to the note names and is read as
  the note `e`, so no working program can depend on it.
- **Renames:** `ILT_ADSR` becomes `ILT_ENV` and `channel_adsr` becomes `channel_env`. As a value, `env` reads the
  current preset, as `adsr` does now in `eval_var`. `tiamat_test`'s log line `ch0 adsr N` becomes `ch0 env N`. Make
  that rename in its own commit, and regenerate the affected goldens (sections of `test_10_paddle_input` and
  `test_11_cycle_settings`) with `--only ... --update`, so the diff is only the word.
- **Shift:** `decay_shift()` and the tempo adjustment stay, now only for D=15 steps. The `ADSR_SUSTAIN` special
  case at `tiamat.c:1782` goes, since row 1's header holds the level now.
- **Constants:** `ADSR_ATTACK_TICKS` and `ADSR_DECAY_TICKS` stay, renamed `ENV_ATTACK_TICKS`/`ENV_DECAY_TICKS`. `DECAY_LIMIT` still assumes row 0's shape, 4
  frames and then 12 stretched steps, and a comment should say any row using D=15 should keep that shape.
  `ADSR_SUSTAIN`/`ADSR_SUSTAIN_SHIFT` go, and the `env=` values become preset numbers.
- **Shared walker:** a new `src/c/envelope.c`/`.h` holds the walker in C (`envelope_start`, `envelope_release`,
  `envelope_step`). The ELF driver and `tiamat_test` use it. The 7800 and NES link `libtiamat.a` but never call it,
  so the archive leaves it out of their builds.
- **One source for the table:** the table is written once, in `assets/envelopes.json`, with a name per row (for the
  docs and the site). `scripts/envelope_tables.py` generates `envelopes.h` for C and `envelopes.inc` for ca65 into
  `build/<target>/` at build time, as `scripts/nes_audio_tables.py` does for the NES. This replaces the three
  hand-synced copies of `BASIC_ADSR`. The fallback, if generating into the ELF and 7800 builds is awkward, is the
  `check_pitch_tables.py` pattern: paste the table and have `make test-scripts` check it.

## 6. TIAMAT ELF (`src/a26_elf/audio_driver.c`)

- Drop `BASIC_ADSR` and `adsr_index()`; include the generated `envelopes.h` and call the shared walker in
  `update_audio()`. Add the per-channel state next to the other shadow arrays.
- In the rest branch (`note == 0`), run the release from `env_note` instead of `continue`, until the level is 0.
- `update_audio()` runs in overblank, and the walker adds a few compares per channel, well within budget.

## 7. TIAMAT 7800 (`src/a78/audio_driver.s`)

- Replace `BASIC_ADSR` and `_tm_adsr_index` with `ENVELOPES` (from `envelopes.inc`, `.align 256`), `ENV_DUR` (16
  bytes), and `_tm_env_step`. `_tm_env_step` takes X = channel and returns the level in A, already masked
  (`and #$0F`) before `_tm_volume`.
- Hold `channel_env << 4` per channel so `ldy` can index the row directly. This could be precomputed when the
  setting changes, or shifted with 4 `asl` each frame.
- New RAM per channel: `env_pos`, `env_left`, `env_note`, and the gate bit (bit 7 of `env_pos`). That is about 6
  bytes for 2 channels.
- `_tm_play_rest_0/1` currently store 0 in AUDV. They become: if gated, start the release; if releasing, play
  `env_note` through the existing `_tm_flat_tuning_*`/`_tm_ring_tuning_*`/`_tm_bend_*` paths into `_tm_adsr_*`.
- Count cycles for the worst case (a step boundary with a stretched duration) against the frame's audio budget in
  `audio_interrupt.s`. A 2-channel walker should be a few dozen cycles.
- Nothing runs the 7800 driver automatically (`make test-golden` exercises only the core). Check rows 0 and 1 by ear
  in js7800 against the current build, and spot-check one new preset's levels in the emulator's RAM view against the
  host log from section 10.

## 8. Enkidu (NES): same change, done afterward

The NES driver has its own copy of the envelope (`adsr` table and `envelope` proc in `src/nes/audio_driver.s`) and
must take the same table and walker, or `env=N` will mean different things on different carts. Do it after the
7800, step by step with the user, as for the rest of the Enkidu audio driver.

**Keep the envelope in software; don't use the APU's hardware envelope.** The pulse and noise channels have a
hardware envelope unit, but it can't play these presets:
- It can only decay, linearly, from 15 to 0, at one of 16 rates: (V+1) quarter frames a step, so 62 ms to 1 s for
  the whole fall on NTSC. There is no attack, sustain level or release, and it can't make a 2 s harp ring or an
  exponential curve. Its loop flag only repeats the fall, as a sawtooth.
- Restarting it means writing `$4003`/`$4007`/`$400F`. On the pulses that also resets the waveform's phase, which
  clicks; the driver caches `pulse_hi` precisely to avoid those writes.
- The driver already turns it off: it writes `$30 | level` (length counter halted, constant volume) every frame,
  the usual way NES music engines play volume envelopes (FamiTracker's volume macros work the same way). The walker
  only changes where `level` comes from.

Each channel:

| Channel | Volume control | With the walker |
|---|---|---|
| ch0, ch1 pulse | 4-bit constant volume | Same as the TIA: every preset plays as written. The pulse DAC is close to linear for one channel, so the geometric decays hold |
| ch2 triangle | None, only on or off (the linear counter is used as a gate) | Plays while the level is above 0, as now, so a preset sets only how long the note sounds; a harp plays its full 2.2 s at full volume unless the next note cuts it. A higher threshold (on while the level is 8 or more) would shorten decaying presets, but changes rows 0 and 1, so try it only if the triangle sounds wrong by ear |
| ch3 noise | 4-bit constant volume | Same as the pulses. Noise drums keep their own per-frame tables |
| ch4 DMC | None for samples (1-bit delta) | Not used: ch4 plays only drum samples, and notes there are silent |

The DMC's `$4011` level does lower the triangle and noise through the APU's nonlinear mixer, and some engines use
it as a crude triangle volume. It also moves the DMC's own output and is far from linear, so this plan doesn't use
it.

Other NES specifics:
- **50 Hz timing:** today `update_audio` runs once a frame (`main.c:442`), after the tick loop, and the envelope
  advances once per call, so it steps per frame. At 50 Hz the player runs 6 ticks every 5 frames, so the envelope
  runs at 5/6 speed: a decay sized for the note doesn't finish before the next one. The walker should step once per
  playback tick: either a separate `envelope_tick` in the tick loop, or `update_audio` taking the tick count. Then
  envelope times are the same on NTSC, PAL and Dendy consoles.
- **RAM:** five channels need about 15 bytes of internal RAM (working state stays out of the battery RAM).
- **Tables:** `nes_audio_tables.py` already generates `audio_tables.inc`, so `envelopes.inc` can come from the same
  build step.
- **Tests:** use the 5-channel host build (`make build-host-5ch`, `test/tmt_5ch/`).

## 9. Decisions (Dec 2026: the recommendations, taken)

| Question | Recommendation |
|---|---|
| Name of the setting | **Decided (Dec 2026): `env=`, with `adsr=` accepted as a synonym** (section 5) |
| Does a stopped program (end, or Esc) release or cut? | Cut. The drivers can tell a stop from a rest by `channel_playback_queue[ch] == NULL` |
| Keep today's 255-frame freeze for row 0? | No: accept the longer decay (section 4). If yes, stop advancing D=15 steps after 255 frames |
| Should fixed durations follow `tempo`? | No. They are clock time: a harp rings as long at any tempo |
| Preset order and number of rows | As in section 3; rows 14 and 15 are spare. Once released, the numbers are part of the language, so settle them before phase 1 lands |
| One source for the table: generate from `assets/envelopes.json`, or paste it into each driver and check it? | Generate (section 5), as the NES build already does for its audio tables |
| How much of the gate logic is shared C? | All of it: `envelope.c` takes the channel's note each tick and returns the level and the note to play, including the rest edge, the release and `env_note`. Then the ELF driver and `tiamat_test` run the same code, and the asm ports mirror one function (section 10) |
| One 6502 walker for the 7800 and the NES? | Yes, if the cycle counts allow: both are ca65, so the walker can be one `envelope.inc` included by both drivers and by a test ROM (section 10) |
| Is `env=` read once per note, or live like `vol=p0`? | Once, at the note's start. A preset changing mid-note would jump between rows |
| Triangle on the NES: on while the level is above 0, or 8 or more? | Above 0, as now (section 8); revisit by ear |
| Which levels does `tiamat_test` log? | Only presets 2 and up (section 10). Logging every channel would rewrite most goldens for no new information, since the unit test covers rows 0 and 1 |

## 10. Tests

| Code | Tested by | Runs in |
|---|---|---|
| Parser synonym | `token_parse_notes_test`, a golden section | `make test-golden` |
| Table rows (well formed; rows 0 and 1 equal today) | generator unit test, `envelope_test` | `make test-scripts`, `make -C src/c test` |
| `envelope.c` walker and gate logic | `envelope_test`, new goldens through `tiamat_test` | `make test-golden` |
| ELF driver | shares `envelope.c`; only its register writes are new | compiled by `make build`; heard in Gopher2600 or on a cart |
| 7800 and NES walker (6502) | an envelope test ROM in Stellerator, against `envelope.c` | new `make test-env` in `make test-golden` |
| Preset sound (do they sound like a harp, a pad?) | listening | by hand: js7800, the ELF, Enkidu in EmulatorJS, hardware if possible |

- **`envelope_test` (new `src/c/envelope.test.c`):** add it to the `test` target, which lists its binaries by name.
  - It runs the new walker on row 0 against today's `adsr_index()` math, for every decay shift 0–7 and note lengths
    1–300 frames, and the same for row 1. It must match frame for frame, except past 255 frames (the accepted change
    in section 4).
  - The same for rests with R=cut: silent on the next frame.
  - The release rules on hand-made rows: a rest before the sustain point, R=own and R=`DUR[n]`, a release cut by
    the next note, a stopped channel.
- **The 6502 walker (new `make test-env`):** a 2600 test ROM, `src/a26_demos/envtest.s`, includes the same
  `envelope.inc` as the 7800 and NES drivers.
  - It runs the walker for each preset on a scripted note and rest pattern and writes the level to AUDV0 once a
    frame.
  - `scripts/run_env_tests.mjs` runs it headless in Stellerator (`scripts/stellerator_node.mjs`, as `make test-tia`
    does) and compares the AUDV sequence with a host run of `envelope.c` on the same pattern.
  - This checks the assembly, not the drivers' register writes, which stay as they are now.
  - If the 7800 and NES walkers can't share one file, the ROM tests the 7800's, and the NES one is checked against it
    by hand.
- **Synonym:** `token_parse_notes.test.c` gets `env` and `en` next to `ads`, all giving the same token. A golden
  section checks that `env=4 c4` and `adsr=4 c4` log the same playback. The existing tests keep `adsr=`, so they
  cover the synonym; the new envelope tests use `env=`.
- **`tiamat_test`:** log the envelope level (`ch0 level 11`) when it changes, but only for channels whose preset is
  2 or more. Existing goldens use only 0 and 1, so they and the ABC evaluator stay untouched.
- **New golden file `test/tmt/test_NN_envelopes.tmt`:** one section per preset; sustain held then released by a
  rest; a rest before the sustain point; a release cut short by the next note; `env=p0` masking; R=cut versus
  R=own; stretched steps at a slow tempo. Add it to `test/abc/evaluator_skip.txt` (with a reason) if the JS
  evaluator doesn't model level lines.
- **5-channel suite:** a short version in `test/tmt_5ch/`.
- **Table generator:** a unit test in `scripts/tests/`. It checks that every row fits 16 bytes, that S points at a
  step that exists, that every D=15 step comes after a 4-frame start and there are at most 12 of them (the shape
  `DECAY_LIMIT` assumes), and that the generated `.h` and `.inc` hold the same bytes.
- **Unchanged:** `make test-golden` must pass without any golden updates for programs that use `adsr=0`/`adsr=1` (beyond the log-line rename in phase 0).

## 11. Documentation

Everywhere, document `env=` as the setting and mention `adsr=` once, as an older name that still works.

- **`settings.md`:** the `adsr` row of the table becomes `env` (values 0–13, presets; lasts until changed;
  `adsr` is a synonym). A new "Envelopes" section covering:
  - the preset list with names and what each sounds like;
  - that rests release some presets instead of cutting them;
  - that slow attacks don't finish on short notes;
  - `env=p0`.
- **`reference.md`:**
  - the settings table (`env=` | 0..13 | preset) and the example at line 187;
  - the grammar line `name := ...`: add `'env'`, keeping `'adsr'`;
  - the Strudel row for `.adsr(.1,.1,.5,.2)` should point to `env=` and the presets.
- **`README.md`:** the `adsr=1` mention at line 87 becomes `env=1`.
- **`CLAUDE.md`:**
  - `make test-env`, `envtest.s` and `scripts/run_env_tests.mjs`, with the other test targets;
  - `src/c/envelope.c`;
  - `assets/envelopes.json` and `scripts/envelope_tables.py` as the one source of the table;
  - the NES driver description;
  - `make test-scripts`.
- **`scripts/README.md`:** the generator.
- **Example library** (7800, ELF and Enkidu): a short harp and a strings example. Keep the Enkidu copy within 31
  columns.
- **Translator (`site/js/tiamat-abc.js`):**
  - Add `en` to the name map at line 2610 (`ad` and `en` both mean `env`) and `env` to `SETTING_NAMES`.
  - Let the passthrough at line 3215 (`/^(adsr|bend|freq|tuning)$/`) accept `env`.
  - The warnings "adsr= has no ABC equivalent" and "notes already decay with adsr=0" become `env=`. The second appears
    in 13 `.warn` goldens under `test/abc/`; regenerate them with `make test-abc` `--update` and check that the
    diff is only the word.
  - A later option: map `%%MIDI program` (for example 46, harp) to a preset.

## 12. Phases

0. Done. `env=` in the parser and the translator, the renames and the reworded warnings, with their regenerated
   goldens. No sound changes, so it can land on its own.
1. Done (the table in C, see "As built"). Table source, generator and its unit test; shared walker and gate logic in `src/c/envelope.c`, with
   `envelope_test`; `tiamat_test` level log; new golden tests. Existing goldens unchanged.
2. Done. ELF driver.
3. Done, except the listening check, which is the user's. 7800 driver: the 6502 walker in `envelope.inc`, the `envtest` ROM and `make test-env` (added to `make test-golden`
   and CI), the cycle count, and the js7800 listening check.
4. Done. Documentation (section 11) and the examples: harp (`env=4`, with `env=5` bass) and strings (`env=10`) replace
   "four on the floor" and "Ring Tone" in slots 1 and 5 of all three libraries, which hold 10 (Esc L 0-9); they are
   `test/tmt/example_08_harp.tmt` and `example_09_strings.tmt`.
5. Done. Enkidu (section 8; see "As built").
