# Enkidu: a TIAMAT port for NES-compatible hardware (plan)

Status: in progress. Phases 1 to 4 (the core loops, the silent ROM, the audio driver, and input: both keyboards and the paddles) are done. Phase 5 (the macro tank and RAM samples) is planned and under review; phase 6 (the web page) is partly done. See section 7. Enkidu is the name of the port; the language and core stay TIAMAT.

## Summary

- **The core needs one small change.** Changing settings alone is not enough. `tiamat.c` still assumes
  two channels in three places: `init_context`, `reset_compiler_state`, and the end of the program swap
  (`channel_adsr[0]`/`[1]`). If you build with `MAX_CHANNELS=5`, channels 2–4 start with a compile index
  of 0 instead of -1. Then `ch2:` is rejected as already assigned, and those channels would replay
  channel 0. The fix turns those `[0]`/`[1]` lines into `for (i < MAX_CHANNELS)` loops, about 15 lines.
  Nothing changes at 2 channels, and the existing golden tests prove that. `tiamat.h` and `repl.c` stay
  untouched.
- **Five channels fit the language as it is.** The channel token range is `0x78–0x7c`, so
  `ch0:`–`ch4:` already parse. That matches the NES sound chip exactly: two pulse channels, triangle,
  noise and the sample channel (DMC).
- **Everything else is platform-side**, the same way it is on the 7800: the audio driver, the status
  bar (`refresh_status_bar` lives in the frontend's `main.c`), the screen, the keyboard, the paddles and
  the example library.

## 1. Target hardware

| Choice | Proposal | Why |
|---|---|---|
| Console | Famicom-compatible (the 15-pin expansion port), NTSC and Dendy timing | Famiclones copy the Famicom expansion port, not the NES one. Dendy is the most common famiclone family |
| Keyboard | Family BASIC keyboard protocol first, Subor protocol as a second driver | Both are documented. libretro FCEUmm implements both, Family BASIC as `RETRO_DEVICE_FC_FKB` and Subor as `RETRO_DEVICE_FC_SUBORKB` |
| Paddle | Arkanoid Vaus controller, with the joypad as a fallback | Explained below |
| Cartridge board | **Decided (Dec 2026): TNROM**, Nintendo's Famicom MMC3 board (mapper 4): 128 KB PRG-ROM (it allows up to 512 KB), 8 KB CHR-ROM font, 8 KB battery-backed PRG-RAM at `$6000`. TKROM, the NES equivalent, needs 128 KB of CHR-ROM | MMC3 is the most widely cloned mapper, and its scanline IRQ can split the screen (RAM samples use a DMC timer instead, section 3). The NES has only 2 KB of internal RAM, against the 7800 build's roughly 3.6 KB, so the cart RAM is required |
| Compiler | cc65's `nes` target with a custom `mmc3.cfg` | No new toolchain: the cc65 git build already used for the 7800 covers it |

**Decided (Dec 2026): two NES-port Vaus controllers plus the keyboard.** The Famicom Vaus and the
keyboard both need the expansion port, which has no pass-through, so the paddles are NES-style Vaus
controllers on the two controller ports (libretro users 1 and 2) and the keyboard is on the expansion port
(user 5):

- `global_inputs[0]` comes from the port-1 Vaus ($4016 D4) and `[1]` from the port-2 Vaus ($4017 D4).
- Without a Vaus, the d-pad sets them: left/right moves input 0 and up/down moves input 1.
  *Decided (Dec 2026): the d-pad no longer moves the cursor (the keyboard has arrow keys); it
  steers the paddles.* *Done (Dec 2026): each paddle comes from its port's Vaus when one answers
  (an empty port or a joypad reads $FF), and the d-pad steers the others. The Vaus fire button is
  ignored. The page defaults to two Vauses and can swap port 1 for a joypad.*
- The port-2 Vaus shares `$4017` D3/D4 with the keyboard. On hardware a disabled keyboard ($4016 bit 2
  = 0) reads as 0, so the ROM reads both Vauses with the keyboard disabled, then scans the keyboard.
  Stock FCEUmm doesn't model that: `FKB_Read` overwrites D1-D4 on every $4017 read (see section 6).

It is not confirmed which keyboard protocol is the more common one on actual famiclones, so Enkidu
reads both (phase 4).

## 2. Audio (5 channels)

| Channel | Hardware | `volume=` | `tuning=` (driver-defined) | Notes |
|---|---|---|---|---|
| `ch0`, `ch1` | Pulse 1 and 2 | 0–15 | Duty: 0 = 12.5%, 1 = 25%, 2 = 50%, 3 = 75% | 11-bit period, so bends are fine-grained |
| `ch2` | Triangle | 0 mutes, anything else plays | ignored | Software envelope (ADSR) only gates it |
| `ch3` | Noise | 0–15 | 0 = normal, 1 = short "metallic" mode | Notes map onto the 16 noise periods |
| `ch4` | DMC sample channel | 0 mutes; scales RAM samples | 0 = ROM samples on the DMC (default), 1 = RAM samples (phase 5) | Drum names play samples here; kit mode (phase 5): notes pick samples |

- **Pitch tables:** new 11-bit period tables for NTSC (1.789773 MHz) and Dendy (1.773447 MHz),
  generated from `assets/tunings.json`. `check_pitch_tables.py` gets an entry for them.
  *As built:* one NTSC table, equal temperament from A4 = 440 Hz (the TIA tunings don't apply to the
  APU), generated at build time by `scripts/nes_audio_tables.py`, so there is nothing pasted to
  check; the ROM rescales it into RAM for PAL and Dendy.
- **50 Hz machines:** the playback rate (`BASE_CPS`) is 60, and Dendy runs at 50 Hz. The frontend gets
  a fractional tick counter, the same idea as the 7800's DLI catch-up loop: it runs 6 ticks every 5
  frames. The region is detected at boot, so there's no core change.
- **Same drum names, new sound:** `kd bd sn sd hh cr rd` (codes 85–89) behave as they do now on
  `ch0`–`ch3`. On `ch4` they trigger samples.
  *As built:* on `ch0`–`ch3` each drum is a short script in `drum_seq` (`audio_driver.s`), one
  (value, level) step per frame: notes on pulse and triangle, noise periods on the noise channel.
  Codes 90–95 have no script and are silent there.

## 3. Samples in RAM

The constraint: the DMC channel can only fetch from `$C000–$FFFF`, which is ROM on normal boards. It
can't read the `$6000` RAM.

**Plan (phase 5, under review): two kinds of sample, chosen by `tuning=` on `ch4`.**

1. **ROM samples (`tuning=0`, the default):** built-in 1-bit samples in the fixed area. The DMC plays
   them on its own, at no CPU cost. `vol=0` mutes; `freq=`, `bend=` and `adsr=` are ignored. Existing
   programs don't set `tuning=` on `ch4`, so they don't change.
2. **RAM samples (`tuning=1`):** 4-bit samples in the battery-backed PRG-RAM, in a store shared with
   the macro tank (section 4).
   - *Decided (Dec 2026):* the timer is a dummy 1-byte DMC sample at rate $F, an IRQ every 432 cycles
     (about 4.1 kHz on NTSC and PAL). The MMC3 scanline IRQ was turned down: it stops during vblank (a
     buzz at the frame rate), needs rendering on, and the scrolling-buffer design wants it for a
     raster split.
   - The IRQ writes `$4011` levels 32–92 around 64 (the ROM drums' center), about 75 cycles a time:
     roughly 17% of the CPU while a sample plays, nothing otherwise. The NMI must `cli` early.
   - `vol=` scales the level (a 256-byte table), `freq=`/`bend=` (and so the paddles) bend the
     playback step, and `adsr=1` holds the sample for the note and loops it from its loop point.
   - A slot with no RAM sample falls back to its ROM sample.
   - Samples get in from the web page (drop a WAV; the page converts it to 4-bit and writes it into
     the store). On hardware, battery-backed RAM keeps them, and the page can download and upload
     the `.sav`.

**Sample codes (decided Dec 2026).** The 11 codes 85–95 all get names. The six new ones are a
general kit: `oh` open hi-hat (90), `cp` clap (91), `cb` cowbell (92), `rm` rim shot (93), `lt` low
tom (94), `ht` high tom (95). That is a lexer change in `tiamat.c` (with goldens and the ABC
translator). The 7800 and 2600 drivers play tabla strokes at 88–93 today (`cr` is dha there); their
tables change to match the kit, and tabla becomes an alternate kit, to be designed later.

**Kit mode (decided Dec 2026).** On `ch4` a note picks a sample slot: `c4` is slot 0 (`kd`) through
`a#4`, slot 10 (`ht`); `b4` and up reach slots 11–47, which only RAM samples fill. Notes below `c4`
are silent. The driver does the mapping, so there is no core change.

**Which channel plays a drum (open).** The DMC can't follow bright noise (it moves 2 levels a
sample), so its hats and cymbals are quiet and dull; the noise channel suits them. The direction under
discussion: each drum plays where it sounds best. Body drums (`kd sn cp lt ht cb rm`) on `ch0`–`ch3`
borrow `ch4` when it's free; bright drums (`hh cr rd oh`) on `ch4` borrow the noise channel when it's
free; otherwise a drum plays from its `drum_seq` script on its own channel, so the six new drums need
scripts too.

**Alternatives worth knowing about:**

- A self-flashing cart (UNROM-512, mapper 30) could copy a RAM sample into flash at `$C000` and play it
  on the DMC at no CPU cost. It's more complex.
- MMC5 can put RAM in `$C000–$DFFF` and adds 2 more pulse channels. Famiclones rarely support it.

**Risks to test:**

- DMC fetches corrupt joypad and keyboard reads, so the driver needs the repeat-until-two-reads-match
  technique. *Done:* `read_controllers` and the keyboard scan read until two reads agree.
- The NMI can interrupt the sample IRQ, which causes audible jitter.
- The DMC output level also changes how loud the triangle and noise channels sound.
- Some famiclone CPUs are reported to swap the pulse duty bits. Not verified.

## 4. Screen and memory

- **Text grid:** 32 columns × 24 rows of buffer, with a 2-row status bar on the 32×30 screen. The font
  is `assets/font8x8.aseprite` in CHR-ROM. 40 columns isn't practical on the NES.
- **Screen updates:** `refresh_source_display` marks rows that changed (`row_status` already exists),
  and the NMI copies at most 1–2 rows per frame to video memory. The cursor is a sprite.
- **Status bar:** the frontend lays it out again for 5 notes, the memory status, the paddles and the
  run rate.
- **RAM (decided Dec 2026): working state in the console's 2 KB, the battery-backed 8 KB for what
  persists.** As built:

| RAM | Holds | Used | Free |
|---|---|---|---|
| Zero page | cc65 runtime, driver and NMI variables | 46 B | 210 B |
| `$0100–$0187` | the NMI's row buffer (the CPU stack grows down from `$01FF`; measured 22 B) | 136 B | – |
| `$0200` | sprite page | 256 B | – |
| `$0300–$07FF` | DATA, BSS (playback stack 360 B, source index, editor and player state), parse stack and tree, C stack (128 B, measured 29 B) | 1,149 B | 131 B |
| PRG-RAM `$6000–$7FFF` (battery) | editor buffer 769 B; 2 × `MAX_PROGRAM_SIZE`, a cache every compile rewrites (they don't fit in 2 KB); `kbd_layout` | 1,794 B | 6,398 B, for the store (phase 5) |

- **The store (phase 5, planned).** A `STORE` segment fills the free PRG-RAM: an 8-byte header
  (`"EK"`, version, `gen`, `busy`, bytes used) and packed records, each a 4-byte head (kind, key,
  length) and a payload. Macros (`'M'`, slots `'0'`–`'9'`, slot 0 the clipboard) are ASCII rows;
  samples (`'S'`, slots 0–47) are a rate byte, a loop start and 4-bit data. Records are packed with no
  gaps, so a delete moves the rest down: in the worst case about 6.4 KB, about 61 ms, so the ROM does it
  in 512 B steps. The ROM and the page both write it: `busy` is set while the ROM is in the middle of
  an operation, and the page pauses the core and writes only when it's clear, then bumps `gen`. At boot
  the ROM checks the structure and keeps the records up to the first bad one. *Decided (Dec 2026): no
  checksum.*

## 5. Repo layout and build

- `src/nes/`, mirroring `src/a78/` (as built): `main.c`, `config.mk` (the `NES_DFLAGS` settings,
  including `MAX_CHANNELS=5`), `mmc3.cfg`, `crt0.s` with the ROM header, `audio_driver.s`,
  `kbd_scan.s` and `keyboard.c` (both keyboards), `nmi.s` (NMI, controllers and Vaus, region detection,
  `bank_peek`), `example_library.c`, and `inputtest.s` with `nrom.cfg`. The font comes from the 7800's,
  converted at build time by `scripts/a78_font_to_chr.py`; the period table and DMC drums by
  `scripts/nes_audio_tables.py`. `inputtest.nes` carries an `ENKIDU INPUT TEST` signature string, like
  the 7800's `KEYPORTARI`; the editor ROM doesn't have one yet.
- Phase 5 adds (planned): `sample_irq.s` (the RAM sample IRQ, in the fixed area), and in `src/c`,
  behind a `REPL_TANK` define that only the NES build sets, `store.c`/`store.h`, the tank commands in
  `repl.c` and a host test, `tank.test.c`. The 7800 build is unchanged.
- `src/c/Makefile` gets a new `TARGET=nes_6502` branch. The top-level `Makefile` gets
  `build-nes-lib`, `build-nes` and site rules that write `roms/enkidu.nes.json` (the
  `repl_storage` and `kbd_layout` addresses from the symbol file; phase 5 adds the store's address
  and size).
- **A 5-channel host test build:** a second host `TARGET` with `MAX_CHANNELS=5`, plus golden tests that
  use `ch2:`–`ch4:`. The existing 2-channel goldens must stay identical after the loop change.
- CI: add the new targets to `build.yml`. No new tools.

## 6. Web page (`site/enkidu.html`, `site/js/enkidu.js`, `site/css/enkidu.css`)

- It does what `tiamat78.html` does: an embedded emulator, the macro tank, synthetic keystrokes, and a
  capture button that reads the editor buffer from emulated RAM. On top of that, a sample drop zone for
  the 11 named drum slots and the kit slots. The tank and the samples are planned as part of phase 5
  (section 7), because they share the store: the browser keeps everything, and a "Cartridge" toggle on
  each item says what is written to the store. The page reads the store back about once a second, so
  what the machine stores shows up in the browser.
- **Emulator (decided): EmulatorJS 4.3.0-pre with the FCEUmm core**, built from the fork
  [DChristianson/libretro-fceumm](https://github.com/DChristianson/libretro-fceumm) (branch `enkidu`) and
  pinned in `emulatorjs.mk` (see CLAUDE.md). Started: `site/enkidu.html` first booted `src/nes/inputtest.s`, a ROM that shows both
  Vaus values and the keyboard matrix; it now boots the editor, `enkidu.nes`, with a joypad on port 0. Findings:
  - Ports are set by number with `gameManager.setControllerPortDevice`: Vaus (514) on ports 0 and 1,
    keyboard (1283) on port 4. The core's menus list neither the keyboard nor a port-0 Vaus.
  - `fceumm_arkanoid_mode=stelladaptor` makes each Vaus read the analog X of its own port, so the page's
    two sliders drive them independently through `simulateInput` (indices 16/17). Verified: $62..$F2
    on each, independently.
  - "Direct Keyboard Input" (`setKeyboardEnabled`) passes key events on the player element to the core
    as a libretro keyboard; the page sends synthetic events the same way.
  - RAM: the core exports `Module.EmulatorJSGetMemoryData("RETRO_MEMORY_SYSTEM_RAM" | "..._SAVE_RAM")`,
    a live view (SAVE_RAM only with the iNES battery bit set). That is the capture/flash path.
  - **Why a custom core.** EmulatorJS's fork of libretro-fceumm predates upstream's keyboard support
    (upstream commit 29a0caf, Sept 2025), so the shipped core has no Family BASIC keyboard. Upstream's
    `FKB_Read` (`src/input/fkb.c`) also clears $4017 D1-D4 on every read, enabled or not, which hides
    the port-2 Vaus. The fork is upstream plus EmulatorJS's Makefile change (threads flag, -O3) and an
    `FKB_Read` fix: $4016 bit 2 is kept in its own latch (FCEUmm's strobe clears `ksmode`, enable bit
    included, before the ROM reads column 0) and D1-D4 are only driven while it is set; `enkidu-v2`
    gives `SuborKB_Read` the same latch. Its CI builds
    the cores with EmulatorJS/build and RetroArch at the commits that built 4.3.0-pre and Emscripten
    3.1.74, so Emscripten stays out of this repo. An upstream PR for the fixes is still to do.
  - **Key remapping (done, Dec 2026):** `enkidu.js` catches typing on the player and taps the Family
    BASIC keys for each character; `@` and `_`, which no browser key reaches, are CTR+2 and CTR+- in
    the ROM. Earlier note: FCEUmm maps PC keys to the Family BASIC keyboard by position (`fkbmap` in
    `src/drivers/libretro/libretro.c`), which does not fit a PC keyboard well. Examples: `@` is bound
    to `RETROK_TILDE`, which a browser probably never sends (it sends Backquote); `_` is Right Alt, KANA
    is Insert, GRPH is Left Alt, and CLR/INS/DEL are Delete/End/Page Down. The page needs its own
    remapping: what each PC key (and shifted key) sends, chosen so typing TIAMAT source works. That
    could be a remap in `enkidu.js` before events reach the core, or a better `fkbmap` in the fork. It
    also needs a Keys popover like the 7800 page's.
- **Look (decided, Dec 2026):** the Enkidu page gets three themes of its own; the TIAMAT pages keep
  their six, since Enkidu runs the language without a TIA chip. From the design
  canvas "Enkidu design proposals" (directions A, B and C, and its shared sidebar): *Cartridge*
  (maroon and gold on cream, a slanted wordmark with a label stripe and an "8-BIT" badge),
  *Multicart* (a famiclone box: night-blue gradient, red rules, yellow type, a starburst badge,
  gray embossed ground) and *Manual* (the neutral one: an operating manual on graph paper, blue
  rule, tabbed nav). None uses Nintendo, Famicom, Dendy or Subor logos or marks. See phase 6b.

## 7. Phases

1. **Core loops.** The `MAX_CHANNELS` loop change, the 5-channel host build and new goldens. Verified
   by `make test-golden`.
   *Done (Dec 2026):* the loops in `init_context`, `reset_compiler_state` and `swap_code_buffers`, and
   a check that a channel token (`ch2:` or `ch2`) is below `MAX_CHANNELS`, reported as "channel
   assignment out of bounds". Before, a 2-channel build indexed past the channel arrays: `ch2:` gave a
   spurious "channel used twice" and `ch3` as a note read garbage. `make -C src/c tiamat_test
   CHANNELS=5` builds `build/<host>_5ch/tiamat_test`; `test/tmt_5ch` and `test/golden_5ch` are its
   goldens, run by `make test-golden` after the 2-channel suite, whose goldens are unchanged. The NES
   build is 5 channels (`NES_DFLAGS`).
2. **A silent ROM.** Boots, shows the editor with the joypad as a stand-in keyboard, compiles programs.
   *Done (Dec 2026):* `build/nes/enkidu.nes` (5 channels since phase 1). Tested in
   EmulatorJS/FCEUmm (headless Chrome): boots into Korobeiniki; A compiles, B plays with the playback
   cursors moving and the notes in the status bar; Select steps through the examples. The editor
   buffer shows up in the core's SAVE_RAM (battery bit set). ROM space was tight: code and data filled
   all but 490 bytes of the 28 KB at `$8000-$EFFF`, plus 3.8 KB free in the fixed `$F000` area, so the audio
   driver (phase 3) needed a larger PRG-ROM with bank switching. Now TNROM at 128 KB: the example
   library moved to bank 0, and banks 1-11 (88 KB) are free for data. C code stays in the linear
   32 KB (about 1.6 KB free below `$F000`, 0.9 KB in the fixed top); banking code would need
   trampolines. *Since the audio driver:* 617 B free below `$F000` and 863 B in the fixed top. Phase
   5 runs code from a bank (below).
3. **Audio driver.** Pulse, triangle and noise, the period tables, the 50/60 Hz tick counter, and ROM
   DMC drums.
   *Done (Dec 2026):* `src/nes/audio_driver.s`. Drum names on ch0-ch3 play short note or noise
   sequences; on ch4 they trigger the DMC samples (notes on ch4 are silent until RAM samples). The
   DMC can't follow bright noise, so its cymbals are quiet: the noise channel suits them better.
   Recorded from EmulatorJS and checked with an FFT: A4 440.5 Hz, A2 110 Hz, triangle A3 220 Hz, an
   arpeggio within a few cents; NTSC, PAL and Dendy are detected (the status bar shows N/P/D) and keep
   the tempo at 50 Hz. Also fixed in the core: a channel with no program kept the last program's
   note after a swap (on the 7800 too).
4. **Input (done, Dec 2026).** Family BASIC keyboard, then the Vaus and joypad paddles, then the Subor keyboard.
   *Family BASIC keyboard done (Dec 2026):* `kbd_scan.s` and `keyboard.c`; the page remaps typing (section
   6). Under FCEUmm, Lode Runner's keyless-row detection made the next scan miss row 0's D1/D2 (RETURN,
   F8), so the ROM instead treats "every key held" as no keyboard. The joypad is read until two reads
   agree (DMC fetches). *Vaus and joypad paddles done (Dec 2026):* `read_controllers` reads the
   joypad and both Vauses in one pass, and `read_vaus` scales the position ($62..$F2) to 0-31 by
   x/4 - x/32, ignoring moves under 3 so a jittery knob doesn't flicker.
   *Subor keyboard done (Dec 2026):* `keyboard.c` has both layouts (tables in bank 0, read with
   `bank_peek`); the scan reads 13 rows only for a Subor. Until RETURN is pressed the status bar
   asks for it ("Keyboard? Press RETURN", `?` in the keyboard column), and where it lands picks
   the layout, kept in the battery RAM (`kbd_layout`); RETURN held at power-on forgets it. The
   page has a Keyboard setting that plugs in either and writes the layout byte, and taps US keys
   for the Subor. FCEUmm's Subor key map sent `RETROK_CARET` for the `` ` ``/`~` key, which no
   browser key presses, and had Pause and NumLock swapped; *fixed in the fork (`enkidu-v3`)*.
   *Subor test (Dec 2026)*, with `inputtest.nes` (13 rows) on `enkidu.html?rom=inputtest&keyboard=subor`
   (device 1539, `RETRO_DEVICE_FC_SUBORKB`), against the Family BASIC keyboard:
   - Both answer with every row reading $1E (nothing held) when idle, so in FCEUmm an idle keyboard
     can't tell which kind it is. FCEUmm's Family BASIC keyboard wraps after row 8 (rows 9-12 repeat
     rows 0-3); its Subor has real keys there (F9-F12, the keypad, Alt, Pause).
   - The Subor matrix matches `suborkb.c`: Enter r4c0d2, Esc r5c1d1, F1 r1c1d1, A r5c1d2, Backspace
     r2c0d2, Up r4c0d3, Shift r7c1d4, Ctrl r5c1d4. Every Enkidu key is there without CTR tricks. The
     backquote key (r12c0d1) wasn't reachable until `enkidu-v3`.
   - FCEUmm's Subor drives $4017 D1-D4 on every read (`SuborKB_Read` has no enable check), so Vaus 2
     reads $00 with the fire bit set. Enkidu treats $00 as no Vaus, so `p1` falls back to the d-pad.
     *Fixed in the fork (`enkidu-v2`):* `suborkb.c` got the same enable latch as `fkb.c`, and Vaus 2
     now reads right with the Subor attached.
   - Before the driver, the editor read a Subor as a Family BASIC keyboard: typing `abc123` gave `c]5-`.
   - Because the idle matrix doesn't identify the keyboard (in the emulator at least), the driver
     will have to tell them apart from a key press, for example by where Enter lands (Family BASIC
     r0c0d2, Subor r4c0d2), and could keep the answer in the battery RAM.
5. **Macro tank and RAM samples** (planned, under review; sections 3 and 4). They share the store, so
   they are one phase, with part of phase 6 (the page's tank and sample slots):
   - *5.0 Code from a bank.* *Decided (Dec 2026): swap the `$8000` window.* A trampoline in the fixed
     area maps the tank code's bank at `$8000–$9FFF`, as `bank_peek` does, and maps bank 12 back. The
     compiler goes first in the linear space, filling `$8000–$9FFF`, and a link-time assert keeps
     everything the tank code calls above `$A000`.
   - *5a Store:* `store.c` (find, put, delete, compact, format), the `STORE` segment, host tests.
   - *5b Machine tank:* in `repl.c`, mark and keep rows into a slot, insert a slot at the cursor, cut,
     with a room check (`NO ROOM`, `TANK FULL`). Proposed keys: Esc M/K/T/X, F4/F5/F6 and SHIFT F5,
     and CTR/Ctrl C/X/V for slot 0. Store operations run in a tank mode, `MF_TANK`, one step per pass
     of the main loop like compiling, so playback isn't disturbed; keys wait meanwhile.
   - *5c Page tank:* the Cartridge toggle, a shared RAM bar, the `gen`/`busy` sync, `.sav` download
     and upload.
   - *5d Sample player:* the six names, `sample_irq.s`, the `tuning=` switch, kit mode, drum routing,
     ROM samples for the new names (about 1.8 KB at `$C000` or above). The driver changes are made
     step by step with the project owner.
   - *5e Page samples:* drop, convert to 4-bit, preview at the NES rate, loop point.
   - *5f Docs.*
   - Still open: the keys (and what Ctrl/Cmd+V does in the browser); whole-row or character marks;
     slots 0–9 or A–Z; the edit buffer size against the store (32×64 leaves about 3.7 KB); whether the
     machine's stores sync to the browser automatically; the drum routing (section 3).
6. **The web page** (EmulatorJS, started early: see section 6). Done: the custom FCEUmm core, the ports,
   the paddle sliders and the key remapping for both keyboards. The page's tank, the look and the
   nav are a mini phase (below), so the site can be shown to a small group before phase 5. Still
   left after it: docs (an `enkidu.md` that maps settings to channels), the lessons panel from the
   canvas, and an upstream FCEUmm PR for the keyboard fixes. The machine tank, the Cartridge toggle
   and the sample slots stay in phase 5.

   **Mini phase 6: three stacked PRs**, each branched from the one before it (`phase6-tank` from
   `main`, `phase6-themes` from `phase6-tank`, `phase6-gate` from `phase6-themes`), merged in that
   order. The gate comes last because it and the themes both change `theme.js`.

   - *6a. Page macro tank* (`phase6-tank`). A tank on `enkidu.html` that works like the 7800 page's:
     snippets kept in the browser, put into the editor by typing or by writing the editor buffer
     directly, and a capture button. No store and no ROM change: the editor buffer is already in
     the battery PRG-RAM (`CART`), and the page already writes `kbd_layout` there.
     - Move the tank out of `tiamat78.js` into a shared `site/js/tank.js` (list, edit, capture,
       type or flash, replace/append, compile after, toast, the translator handoff dialog). Each
       page gives it an adapter: `cols`, `rows`, `read()`, `write(text)`, `type(text)`,
       `compile()`. The 7800 page must behave as before.
     - Enkidu's adapter: `read`/`write` go through `RETRO_MEMORY_SAVE_RAM` at `repl_storage - $6000`
       (`roms/enkidu.nes.json` already has `repl_storage`, `cols` and `rows`); `type` is the
       existing key taps (`typeText`); `compile` taps F1. A write shows within about 12 frames,
       because `stage_screen` redraws two rows a frame in turn when no row is marked changed.
       Rows past 24 and columns past 32 are left out, and the toast says so, as on the 7800.
     - Separate tanks: the key `enkidu-macro-tank` and NES seeds that use `ch2:`-`ch4:`. "Flash to
       memory" is off by default, as on the 7800.
     - The sidebar becomes two tabs, TANK and KEYS (the canvas's sidebar, which also covers the Keys
       popover). The setup table moves under KEYS.
     - ABC translator: a "Play on Enkidu" button next to "Play on 7800". It translates at
       `width: 32`, shows the column meter against 32, and hands the program over under
       `enkidu-import`. `enkidu.html` plays it once the emulator is up and asks whether to keep it.
     - The translator's target is a choice (7800 or Enkidu) that sets the width, the meters and the
       "Play on ..." button, rather than a second button.
     - *Found while building it (Dec 2026):* the buffer did not survive a reload, for two reasons.
       The ROM loaded example 0 at every power-on; `main.c` now keeps a buffer that is still
       printable text ended by its 0 (`repl_reset` in `repl.c` is `repl_init` without the clear),
       about 110 bytes. And EmulatorJS writes the battery RAM to IndexedDB only every 5 minutes,
       while its own `beforeunload` handler ("exit": save, restart, unmount) leaves that copy empty;
       `enkidu.js` saves every 5 seconds, when hidden and on unload, and stops the event before
       EmulatorJS's handler. An edit half a second before a reload is kept. `repl_storage` is ASCII.
     - Checked in headless Chrome: capture, flash, typing, a translated reel handed to each page,
       the 7800 tank unchanged, and `make test-golden`. Still to try by hand: both keyboards while
       playing, and a real O'Neill's tune.
   - *6b. Three themes* (`phase6-themes`). The look in section 6: Cartridge, Multicart and Manual,
     for the Enkidu page only (`<html data-theme-set="enkidu">`, saved as `enkidu-theme`). The
     other pages keep the six TIA themes; a first draft that gave every page the three was undone.
     - `theme.js` sets their variables and `data-ek` on `<html>`. `site/css/enkidu.css`, keyed on
       `data-ek`, does what colors can't: the header, the background (cream, embossed, graph paper),
       button shapes, the emulator bezel, the footer. Keyed on an attribute, not the page, so the
       gate can wear an Enkidu theme on any page (`TiamatTheme.enkidu(element)`).
     - The name in the corner is ENKIDU, as the canvas draws it: Cartridge, Dela Gothic One,
       slanted gold with a label stripe and an 8-BIT badge; Multicart, Enkidu Bold outlined in red
       over 恩奇都, a "5 IN 1" starburst, the model line and the strapline with a sticker;
       Manual, Enkidu Thin with a red cursor under the manual's caption. No TIA stripe.
     - Enkidu Bold and Enkidu Thin, the canvas's two original 8x8 fonts, are in `site/fonts/`;
       Enkidu Bold is the pixel face. The rest are Google Fonts, loaded for the current theme only.
     - Role variables `--card`, `--line`, `--code`, `--head`: the Enkidu themes set them, and on the
       TIA pages `site.css` derives them from the six themes' colors, so the shared tank follows both.
   - *6c. Challenge gate* (`phase6-gate`). Until the visitor answers a challenge with the word
     "hanapai" (any case), the Enkidu page shows only a popup asking for it, and nothing else loads:
     no emulator, no ROM. *Changed after merging (Dec 2026):* the first version gated every page; now
     only the Enkidu page has the gate, and the other pages open as usual but hide their links to
     Enkidu (and the translator's Enkidu target) until the word has been given. The answer is kept in `localStorage` (`tiamat-hanapai`), so it holds across
     the whole site and across visits in that browser. A new browser, a private window or cleared
     storage asks again. It isn't a secret: the word is in `theme.js` for anyone who reads it.
     - In its own `site/js/gate.js`, loaded in every page's `<head>` right after `theme.js` and not
       deferred (not in `theme.js` itself, so the 6b and 6c branches don't collide). Without the answer it adds a
       `locked` class to `<html>` before the page paints; `site.css` hides everything under `body`
       but the gate. On `DOMContentLoaded` it adds the popup (a `<dialog>` with one field). A wrong
       answer shakes the field and gives no hint. The popup is Enkidu's on every page: an ENKIDU
       band in the Enkidu theme last chosen (else Cartridge), with that theme's frame and ground,
       through `TiamatTheme.enkidu` and `css/enkidu.css`, which it loads on the TIA pages.
     - It exposes `window.TiamatGate.ready`, a promise. `enkidu.js`, `tiamat78.js` and `demos.js`
       wait for it before they load an emulator or a ROM, and the translator's handoff waits for
       it too.
     - Once past the gate, the nav shows on every page, now with an Enkidu link. `?lock` forgets the
       answer, for testing.
     - The `localStorage` key is shared with every page on the same origin (on github.io, the whole
       `dchristianson.github.io` domain), hence the `tiamat-` prefix.
     - *Removed (Dec 2026):* Enkidu is open to everyone. `gate.js` and its styles are gone, every page
       links to Enkidu, the translator always offers its Enkidu target, and the emulators load at once.

## Open questions

1. ~~**Keyboard protocol to target first**~~: both, chosen by where RETURN lands (phase 4).
2. ~~**Is the ~15-line loop change in `tiamat.c` acceptable?**~~ Yes: done in phase 1, with the
   2-channel goldens unchanged.
3. ~~**Web emulator**~~: decided, EmulatorJS with a patched FCEUmm core (needs Emscripten).

## Sources

- [NESdev: DMC](https://www.nesdev.org/wiki/DMC)
- [NESdev: PSG / $4011 PCM](https://nesdev.org/wiki/PSG)
- [NESdev: Family BASIC Keyboard](https://nesdev.org/wiki/Family_basic_keyboard)
- [libretro FCEUmm docs](https://docs.libretro.com/library/fceumm/)
- [libretro-fceumm source](https://github.com/libretro/libretro-fceumm) (`src/input/fkb.c`, `suborkb.c`,
  `arkanoid.c`; `src/drivers/libretro/libretro.c`)
- [EmulatorJS cores](https://emulatorjs.org/docs4devs/cores)
- [Mesen input docs](https://www.mesen.ca/docs/configuration/input.html)
