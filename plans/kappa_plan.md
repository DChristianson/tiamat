# KAPPA: a TIAMAT port for the Mega Duck Super Junior Computer (plan)

Status: research and planning only. Nothing is built yet. KAPPA is the name of the port; the language
and core stay TIAMAT. The template is Enkidu (`enkidu_plan.md`, `src/nes/`), and this plan follows its
structure. Sections 1 to 7 map each part of Enkidu onto the Mega Duck. Section 9 lists the decisions
that are open.

Sources: most Mega Duck facts come from one community source, bbbbbr's
[megaduck.dev](https://megaduck.dev/) (the old [megaduck-info](https://github.com/bbbbbr/megaduck-info)
URL redirects there), and from the GBDK-2020 code and docs that bbbbbr also wrote. Facts that come only
from that one source are marked *(single source)*. Facts nobody documents are marked *(unknown)*.

## Summary

- **The CPU is not a Z80.** The Mega Duck runs the Game Boy's SoC core, the Sharp SM83 (also called
  LR35902 or "GB-Z80"), at 4.194304 MHz. Z80 code and SDCC's `z80` port don't run on it. The target is
  SDCC's `sm83` port, which GBDK-2020 wraps and which has a `duck` platform. That is one new toolchain,
  which adds to cc65, gcc and arm-gcc.
- **The core needs a small `platform.h` change and nothing else.** That covers SDCC's lack of
  `__attribute__((packed))` and the `IL_READ16` and assert branches (section 5). `MAX_CHANNELS=4`
  already works after Enkidu's loop change: `ch0:`-`ch3:` parse, and `ch4:` is reported as out of
  bounds.
- **There are four channels, as on a Game Boy:** pulse with sweep, pulse, a 32-sample 4-bit wave
  channel, and noise. The Mega Duck shuffles the audio register addresses. Four of its registers also
  swap nibbles, and NR32 encodes volume differently, so the driver can't just copy a Game Boy driver.
  Volume changes are the hard part: the hardware has an envelope, but changing the volume of a note
  that is already playing needs a retrigger (which can click) or the "zombie mode" trick, which no one
  has verified on the Mega Duck.
- **It has much more RAM than Enkidu.** The Game Boy-class machine has 8 KB of WRAM, against the NES's
  2 KB. Working state, the editor buffer and both program buffers all fit, so a cart doesn't need RAM.
  Persistence is optional: the laptop's RAM ("memory card") slot holds battery-backed SRAM.
- **The screen is small: 160×144 in 4 shades of gray.** The 7800 editor font is natively 4 pixels
  wide (7800 160A mode), so two characters fit in each 8×8 tile and the screen holds **40 columns ×
  16 rows**, which is the 7800's width. The cost is drawing text into tiles in software ("soft
  tiles"). The simpler fallback is 8×8 tiles: 20 visible columns, with the hardware scrolling across a
  32-column buffer.
- **Typing goes through the serial link port.** The laptop keyboard is a peripheral with its own
  controller. It speaks a command/reply protocol on the link port: send a "get keys" command, and it
  answers with a 4-byte packet holding one scancode and the modifier flags. Polling faster than about
  every 20 ms can lock it up, so the editor polls every other frame. The keyboard has **no `~`, `|`
  or `^` key**, and the Spanish layout has no `@`, but TIAMAT needs all of them (`~` is the rest, the
  most common character in the test programs). They need remaps (section 4).
- **No web emulator runs it yet.** EmulatorJS ships only gambatte for Game Boy, with no Mega Duck
  support. The Mega Duck libretro core (SameDuck) doesn't document laptop or keyboard support. The
  Enkidu approach carries over: fork bbbbbr's Super Junior SameDuck, which does emulate the laptop
  keyboard, add libretro keyboard input to it, and build it for EmulatorJS in the fork's CI. Until that
  exists, a DMG (`.gb`) build of the same source can run in the stock gambatte core, with the page
  writing programs into emulated RAM.

## 1. Target hardware

| Item | Fact | Source / confidence |
|---|---|---|
| Machines | Mega Duck / Cougar Boy handheld (Welback, 1993). Laptops: **Super Junior Computer** (Hartung, Germany) and **Super QuiQue** (CEFA Toys, Spain) | [Wikipedia](https://en.wikipedia.org/wiki/Mega_Duck), [megaduck.dev](https://megaduck.dev/) |
| CPU | Sharp SM83 in the Game Boy SoC, 4.194304 MHz (1.048576 M-cycles/s) | Wikipedia; megaduck.dev says "mostly identical to the original Game Boy" |
| RAM | Handheld: 16 KB in two 8 KB chips, which is 8 KB WRAM plus 8 KB VRAM as on the DMG. HRAM (127 B) is in the SoC | Wikipedia. Extra RAM inside the laptop is *(unknown)* |
| Laptop extras | System ROM (menu and apps), a cart slot, a second slot for a battery-backed SRAM "memory card", a keyboard with 24 piano keys, an RTC, a speech module with 6 phrases, a printer port, and a tethered gamepad | megaduck.dev *(single source)* |
| Screen | 160×144, 4 shades, 59.73 Hz (DMG timing), no color | Wikipedia (handheld). The laptop's panel is presumed the same *(unknown)* |
| Boot | **No boot ROM, no header, no logo, no checksum.** Entry is at `$0000` (the Game Boy's is `$0100`). Registers are random at power-on, and VRAM isn't cleared (the laptop's System ROM leaves its font tiles there). "Do not apply checksum to ROM" | megaduck.dev, [GBDK docs](https://gbdk.org/docs/api/docs_supported_consoles.html) |
| Video registers | Moved to `$FF10-$FF1B` (LCDC `$FF10`, STAT `$FF11`, SCY/SCX `$FF12/13`, OBP0/1 `$FF14/15`, WY/WX `$FF16/17`, LY `$FF18`, LYC `$FF19`, DMA `$FF1A`, BGP `$FF1B`). LCDC bits are permuted (BG enable on bit 6, window map on bit 3, BG map on bit 2, sprite size on bit 1, sprites on bit 0) | megaduck.dev. GBDK's `hardware.h` handles these |
| Audio registers | Moved to `$FF20-$FF46`, partly out of order (NR11/NR12 and NR33/NR34 swap addresses, NR51 at `$FF46`, NR52 at `$FF45`). **NR12, NR22, NR42 and NR43 swap nibbles.** NR32 volume: `01` = 25% and `11` = 100% (the reverse of the Game Boy). Wave RAM isn't documented | megaduck.dev, GBDK docs. GBDK does **not** convert the values automatically |
| Joypad | Handheld: DMG-style. The laptop's tethered pad uses a DMG/MGB-style two-group matrix. That it is read through P1 (`$FF00`) is likely but *(unknown)* | [Quique gamepad](https://megaduck.dev/docs/Quique_gamepad.html) |
| Link port | Same signals and SC/SB behavior as the Game Boy. On the laptop it carries the keyboard, RTC, speech and printer | megaduck.dev |

### Why "Z80 target" means SM83 here

The SM83 is a cut-down, modified 8080/Z80 hybrid. It has no `IX`/`IY` index registers, no shadow
registers, no `IN`/`OUT` (I/O is memory-mapped at `$FF00`, reached with `LDH`), no block
instructions, most `ED`-prefix opcodes missing, and a different flags register. It adds `LDH`,
`LD (HL+)`/`(HL-)` and `SWAP`. Z80 binaries and SDCC's `-mz80` output won't run on it. For the
compiler this means:

- **The port is `sm83`.** GBDK-2020 has called it that since 4.1.0, with SDCC 4.2; it was `gbz80`
  before.
- **There is no `IX` frame pointer.** Locals on the stack are reached with `LDHL SP,#n` sequences, so
  code that indexes stack frames or structs through pointers is bulky. The core already keeps hot
  locals `static` for cc65 (`update_controls`, `update_channels`), and that helps here too.
- **There is no hardware multiply or divide,** the same as on the 6502. SDCC calls library routines.
- **`int` is 16 bits** and pointers are 16 bits, as with cc65. The core already handles that.

## 2. Gap table: Enkidu → KAPPA

| Area | Enkidu (NES) | KAPPA (Mega Duck Super Junior) | Work |
|---|---|---|---|
| CPU / compiler | 6502, cc65 (`-t nes`), ca65 asm | SM83, SDCC `sm83` via GBDK-2020 (`lcc -msm83:duck`), sdasgb asm | New toolchain. `platform.h` branch. Drivers rewritten in SM83 asm (or C first) |
| ROM / banking | TNROM (MMC3) 128 KB: a linear 32 KB of code plus data banks read through `bank_peek` | Without a mapper: 32 KB fixed (`.bin`/`.duck`). With **MD2**: 16 KB fixed bank 0 plus a switchable 16 KB at `$4000`, register `$0001`, up to 256 KB *(single source)* | Same "code linear, data via peek" model: keep bank 1 mapped, switch only inside a bank 0 `bank_peek`. Whether it fits in 32 KB is the open question (risk 2) |
| Header / boot | iNES header, `crt0.s` with vectors at `$FFFA` | No header. Entry at `$0000`, ISR vectors at `$40-$60`, random registers, VRAM uncleared | GBDK's duck crt0 handles this. Call `duck_check_model()` *before* touching VRAM |
| Work RAM | 2 KB internal plus 8 KB battery PRG-RAM (required) | 8 KB WRAM `$C000-$DFFF`, HRAM `$FF80-$FFFE` | Everything fits in WRAM (section 3). Keep `$DBFC-$DBFE` unused (the Spanish System ROM's RTC signature) |
| Persistence | Battery PRG-RAM: buffer, layout byte, program cache | Optional SRAM memory card in the laptop's second slot: MD0-style register `$1000`, upper nibble selects an 8 KB bank (0-3) at `$A000`. MD20S is MD2 ROM banking plus this | Explicit save/load (Esc command) after a write/read probe. Never put the stack in SRAM (a known hang) |
| Audio | 5 ch: 2 pulse, triangle, noise, DMC | **4 ch**: pulse with sweep, pulse, wave (32×4-bit), noise | `MAX_CHANNELS=4`. New driver with Duck register macros |
| Volume | Pulse/noise 4-bit volume writes, triangle gated | NRx2 initial volume plus hardware envelope. Changing it mid-note needs a retrigger or zombie mode. Wave has 4 levels | Hybrid envelope strategy (section 3), chosen after a test ROM |
| Pitch tables | `nes_audio_tables.py`, 3 regions | `kappa_audio_tables.py`: one clock, pulse `2048 - 131072/f`, wave `2048 - 65536/f`, noise NR43 table | One table, no region rescaling |
| Region / timing | NTSC/PAL/Dendy detection, 6 ticks per 5 frames at 50 Hz | One machine at 59.7275 Hz. TIAMAT plays 60 ticks/s, so one tick per frame is 0.46% slow | Optional Bresenham extra tick (1 per ~220 frames), like Enkidu's `tick_phase`. No detection |
| Text grid | 32×24 buffer, 8×8 CHR font, 2-row status bar, NMI copies 2 rows a frame | 160×144 = 20×18 tiles. Option A: 4-px 7800 font, 2 characters per tile, **40×16 visible** (40×24 buffer, as on the 7800). Option B: 8×8 font, 20 visible columns, SCX scrolls a 32-column buffer | Decision (section 3). New font converter. VBlank/HBlank copy, OAM DMA from HRAM |
| Status bar | 2 rows × 32 columns at the bottom, palette 1 | 2 rows on the **window layer** (WY = 128), which doesn't scroll. 40 or 20 columns | Re-lay out for 4 notes |
| Cursors | Sprites, one palette per channel | OAM sprites, but only 2 monochrome sprite palettes | Tell the channels apart by shape (block, underline, corner marks) |
| Keyboard | Family BASIC/Subor matrix scanned on `$4016/7` | Laptop keyboard over serial: command → 4-byte reply (length 4, flags, scancode, checksum). One key at a time, plus a hardware repeat flag. Poll every ≥20 ms | Port of GBDK's `duck_io` (or use it). German and Spanish tables. Remaps for `~ \| ^ @` |
| Paddles | Two NES-port Vaus, d-pad fallback | No analog input. Gamepad d-pad (left/right `p0`, up/down `p1`), and **piano keys as `p0`** (proposal) | Section 4 |
| Joypad buttons | A = Esc U, B = Esc P, Select = next example | The same, from P1 on the handheld and (probably) the laptop's pad | `read_joypad` with debouncing |
| Emulator / site | EmulatorJS plus a patched FCEUmm core (fork, CI, pinned in `emulatorjs.mk`) | No EmulatorJS core. Candidate: fork of [Super Junior SameDuck](https://github.com/bbbbbr/SuperJuniorSameDuck) with libretro keyboard input, built in its CI. Interim: a DMG build in stock gambatte | Section 6 |
| CI / tools | cc65 and dasm built from pinned commits | Plus a pinned GBDK-2020 release tarball (with SHA-256), or SDCC built from a pin | `tools.mk`, `check-tools`, `build.yml` |

## 3. Audio, screen and memory

### Audio (4 channels)

| Channel | Hardware | `volume=` | `tuning=` (driver-defined) | Notes |
|---|---|---|---|---|
| `ch0` | Pulse 1 (with sweep) | 0-15 | Duty: 0 = 12.5%, 1 = 25%, 2 = 50%, 3 = 75% (same as Enkidu) | 11-bit period, lowest note 64 Hz (C2). C1-B1 move up an octave. NR10 = 0 (sweep off) |
| `ch1` | Pulse 2 | 0-15 | Duty, as ch0 | |
| `ch2` | Wave | 4 levels: 0 mutes, then 25/50/100% (Duck NR32 encoding) | **Wavetable select**: 0 = triangle (the Enkidu ch2 sound), then saw, sine, square, and 2600-flavored poly patterns | Plays an octave lower than pulse for the same period, so it reaches C1. Changing the table means DAC off, write, retrigger (a click, and on DMG-class hardware wave RAM can only be written while ch3 is off) |
| `ch3` | Noise | 0-15 | 0 = 15-bit LFSR, 1 = 7-bit (metallic or tonal) | Notes map onto the NR43 shift/divider pairs, `262144 / (r · 2^s)` Hz. Drum names play presets here |

- **Pitch tables.** `scripts/kappa_audio_tables.py` would write the pulse table (`x = 2048 -
  131072/f`), the wave table (`2048 - 65536/f`), the NR43 noise table and the wavetables, as an sdas
  include or C header, generated at build time like `nes_audio_tables.py`. Equal temperament from A4 =
  440 Hz: the TIA tunings in `assets/tunings.json` don't apply, so `check_pitch_tables.py` has nothing
  pasted to check, the same as Enkidu. A `scripts/tests/` unit test checks the formulas instead. At B7
  the pulse period resolution is about ±26 cents (B7 itself lands 9 cents sharp), and 1/8-semitone
  bends step coarsely in the top octave. The wave channel is coarser there, so its top octave could
  fold down.
- **Duck register macros.** The driver writes registers through its own names (`DUCK_NR12` etc.).
  Values go through `NIB_SWAP` for NR12/22/42/43 and the NR32 conversion
  `((~v + 0x20) & 0x60)` (GBDK docs). A `-D KAPPA_DMG` build uses the Game Boy addresses and values.
  Don't write channels as sequential register blocks: the Duck's address order breaks that
  (megaduck.dev).
- **Envelope and volume: the main audio risk.** TIAMAT's software ADSR (4 attack steps, then 12
  decay steps, each every `2^channel_decay_shift` frames) and `volume=` changes need per-frame volume
  control. On this APU:
  1. **Hardware envelope at note start.** Set the initial volume and envelope pace so the decay runs in
     hardware. A Game Boy envelope step is `n/64` s, so decay shifts 0-2 (1, 2 and 4 frames) map to `n`
     = 1, 2, 4. Longer decays don't fit (`n` stops at 7).
  2. **Retrigger.** Write NRx2, then NRx4 with the trigger bit and the same period. This is reliable
     everywhere and what most Game Boy trackers do, but it restarts the envelope and length and can
     click. On noise it also resets the LFSR.
  3. **Zombie mode.** Writes to NRx2 while a channel plays nudge its volume without a retrigger. This
     is documented for DMG/CGB in the [gbdev wiki](https://gbdev.gg8.se/wiki/articles/Gameboy_sound_hardware#Obscure_Behavior),
     but it differs between models and clones and is **unverified on the Mega Duck**.

  Proposal: (1) for plain notes, (2) for volume, bend-gate and long-decay changes, rate-limited to
  when the 4-bit level actually changes, and (3) only if the audio test ROM shows it working in SameDuck
  *and* on hardware.
- **Panning (NR51).** TIAMAT has no pan setting. The default is everything centered. An option is a
  frontend setting (ch0 left, ch1 right). See the open questions.
- **Drums.** `kd bd sn sd hh cr rd` play noise presets on `ch3` and short tonal or noise sequences on
  `ch0`-`ch2`, as in Enkidu. There is no sample channel. Wave-channel PCM streaming is possible but
  costly; leave it out.

Sources: [Pan Docs audio registers](https://gbdev.io/pandocs/Audio_Registers.html), megaduck.dev,
GBDK docs. bbbbbr's [hUGEDriver MegaDuck port](https://github.com/bbbbbr/hUGEDriver) and its
`hardware.inc` are a worked example of the register remap.

### Screen

The Game Boy draws 8×8 tiles from 384 tile slots in VRAM, through a 32×32 BG map, a window layer
and 40 sprites (at most 10 per line). The two options:

- **Option A (recommended): a 4-pixel font in soft tiles, 40 columns.** The 7800 font in
  `src/a78/repl_font.s` is 4 pixels wide (160A mode). `a78_font_to_chr.py` doubles it for the NES, so
  on the Game Boy it can be used as is, two characters per tile. 40 columns × 16 rows visible = 20×16
  = 320 tiles, plus 40 for the status bar, which is more than the 256 one LCDC tile mode can address.
  So an LYC interrupt at line 64 flips LCDC's tile-data bit: rows 0-7 use the `$8000` blocks, rows
  8-15 the `$8800` blocks, and the status bar and sprite tiles share the middle block that both modes
  see. This mid-frame switch is a standard Game Boy technique, but it is timing-sensitive, and serial
  and timer ISRs must stay short. The buffer is the **7800's 40×24 with a 16-row viewport**
  (`REPL_VIEWPORT_ROWS=16`), so the 7800 example library works as is, with no reflow.
  - *Drawing cost:* a character change redraws one tile. Plane 1 stays 0, so that is 8 of its 16
    bytes. VBlank is 1,140 M-cycles, enough for about 150-180 bytes of unrolled copy plus the OAM DMA,
    and HBlank writes add more. A full redraw (a load, or a viewport scroll) is about 2.5 KB, roughly
    6-10 frames.
  - *Readability* of a 3+1-pixel font on a 2.7" panel is the risk. Check it on SameDuck and on
    hardware early (phase 1).
- **Option B (fallback / phase-1 MVP): 8×8 font, 20 columns visible.** The 32×24 Enkidu buffer
  lives directly in the 32-wide BG map, and SCX/SCY follow the cursor. The VRAM cost is trivial (32
  bytes a row) and it reuses Enkidu's 31-column library. But only 20 of the 32 columns are on screen
  at once.
- **Both:** a 2-row status bar on the window layer (WY = 128, WX = 7). The editor cursor and up to 4
  playback cursors are OAM sprites from a shadow OAM page in WRAM, DMA'd from an HRAM routine each
  VBlank (GBDK provides this). Channel cursors differ by shape, not color. `__TRACK_ROW_STATUS__`
  marks changed rows, as on Enkidu.
- **Font converter:** `scripts/a78_font_to_gb.py`, or a `--gb` mode in `a78_font_to_chr.py`. It
  writes 2bpp tiles: for option A a 4×8 glyph strip that the runtime composes into tile pairs, for
  option B doubled 8×8 glyphs, plus cursor tiles.
- **Status bar layout (40 columns):** `KAPPA A.PI M+++ 10 10 K =`, then 4 notes. With 20 columns,
  4 notes × 4 = 16 characters still fit on row 1, and row 0 drops the name.

### RAM (8 KB WRAM)

| Area | Holds | Size (est.) |
|---|---|---|
| `$C000` page | shadow OAM (page-aligned for DMA) | 160 B |
| DATA/BSS | core state at `MAX_CHANNELS=4` (Enkidu measured about 1.1 KB at 5 channels), frontend, key queue | ~1.2 KB |
| Editor | `repl_storage` 40×24+1 = 961 B (option A) or 769 B (B), source index 24×5 = 120 B, `row_status` | ~1.1 KB |
| Programs | `progRAM0/1`, 2 × `MAX_PROGRAM_SIZE` (512 now. Could rise to 1024, see the open questions) | 1-2 KB |
| VRAM staging | tile and row buffers | ~0.3 KB |
| Stack | top of WRAM, below `$DFFF`. crt0 sets SP (the laptop's power-on SP isn't reliable) | 0.5 KB |
| Free | | ~2.5-3.5 KB |
| HRAM | OAM DMA routine, ISR scratch | <64 B |
| SRAM card (optional) | saved buffer(s), keyboard layout byte | 8-32 KB |

## 4. Input

### The laptop keyboard (serial)

From GBDK-2020's `duck/laptop_io.h` and its keyboard example, and from the
[Quique disassembly notes](https://github.com/bbbbbr/megaduck-quique-disasm/blob/main/docs/Megaduck%20Quique%20info.md)
*(single source family: bbbbbr)*:

- **Init:** `duck_io_laptop_init()` runs the handshake. It sends bytes 0-255 with 1 ms gaps, waits up
  to about 206 ms for `0x01`, then expects to receive 255..0 back, and replies `0x01` (OK) or `0x04`.
  That is roughly 0.5 s at boot. It fails on a handheld, which is how the ROM tells them apart: fall
  back to joypad-only, like Enkidu without a keyboard. `duck_check_model()` reads the System ROM's
  leftover VRAM tiles to tell the German and Spanish models apart, so it has to run first.
- **Poll:** `DUCK_IO_CMD_GET_KEYS` returns `[0x04, flags, scancode, checksum]`, where the four bytes
  sum to `0x100`. Flags: repeat `0x01`, caps `0x02`, shift `0x04`, left PrintScreen `0x08`. The
  scancode is 0 for no key. While a key is held, the hardware sends repeat packets with scancode 0.
  **Only one key per packet**, so there is no rollover.
- **Rate:** GBDK's example polls every other frame (about 32 ms) and warns that "laptop serial command
  intervals below 20 msec may cause laptop hardware lockup". A poll is several serial bytes at 8 KHz
  plus ms delays, so it is blocking in GBDK. KAPPA should run it as an interrupt-driven state machine,
  so a poll doesn't take a big piece of a frame away from the compiler and the screen. If it stays
  blocking, run it after `update_audio`.
- **Scancodes** (`duck/laptop_keycodes.h`): F1-F12, Esc, Help, Backspace, Enter, Delete, arrows, Page
  Up/Down, calculator keys (`M-`, `M+`, `MR`, `√`, `×`, `÷`, `+`, `-`, `=`), and piano keys (`DO`..`SI_2`
  naturals `0xBB`..`0xEF`, sharps `0xBA`..`0xEA`). There are no Ctrl, Alt, Tab or Insert codes, and
  some gaps are unconfirmed.
- **Layouts:** GBDK has a Spanish table and a partial German remap: Y and Z swap, the dash key types
  `@`, the `º` key types `#`, `ß`, `Ü`, and its `^` and `#` handling are TODOs. **The Super Junior is
  the German model**, so its table needs work and checking on a real machine.
- **Characters TIAMAT needs and the keyboard lacks:** `~` (the rest, about 1,000 uses in
  `test/tmt`), `|` (`|+ |- |~ ||~`), `^` (octaves), `@` (Spanish only lacks it) and `#` (Spanish; `s`
  works for sharps). Proposal: the calculator keys type them (`M-` → `~`, `M+` → `|`, `MR` → `^`, `√`
  → `@`), shown in a Help-key overlay. Help could also be a "compose" prefix.
- **Editor keys (as Enkidu):** F1 compile (Esc U), F2 play/pause (Esc P), F3 load (Esc L), Esc, Enter,
  Backspace deletes backwards, Delete forwards. Insert/overwrite has no Insert key, so use F4. KAPPA
  does its own key repeat (GBDK's example does too: the hardware repeat is "too fast, mostly").

### Paddles and the gamepad

- There is no analog input. As Enkidu does without a Vaus, the d-pad steers `p0` (left/right) and
  `p1` (up/down), 0-31. A = Esc U, B = Esc P, Select = next example.
- **Proposal: the piano keys drive `p0`.** The last piano key pressed sets `p0` = 0..23 (DO = 0 up to
  SI_2 = 23), so a program like `ch0: c4 |+ p0` plays from the piano. Release detection depends on
  the repeat and scancode-0 packets, so it is monophonic and laggy (about 32 ms). It's a nice laptop
  feature and needs no lexer change.
- The laptop gamepad is probably read on P1 *(unknown)*. The Quique notes also describe a System ROM
  mapping of pad buttons to keys (Start → Esc, Select → Enter, A/B → Page Up/Down), so the inputtest
  ROM must show both sources.

### Not used (for now)

- **RTC:** could seed `randbyte` *(not needed: the frame count works)*.
- **Speech (6 phrases):** could confirm a compile, for fun.
- **Printer:** could print a listing; out of scope.

## 5. Core library (`src/c`) changes for SDCC sm83

1. **`platform.h`:** add an SDCC branch (`#if defined(__SDCC)`, or `__SDCC_sm83` / GBDK's
   `__PORT_sm83`):
   - `__PACKED__` becomes empty. SDCC doesn't take GCC's `__attribute__` syntax (to confirm) and
     doesn't pad structs on sm83.
   - `IL_READ16` reads directly, as on cc65: the SM83 is little-endian with no alignment rule.
   - `TIAMAT_ASSERT` becomes a no-op, to save ROM.
   - Keep `__TRACK_ROW_STATUS__` (it is already defined outside cc65).
2. **`repl.h`:** use the macro form of `set_mode` and the other mode helpers for SDCC too. They are
   `static inline` today, which SDCC accepts, but the macros are smaller.
3. **`tiamat.c`:** the `#pragma bss-name` blocks are `__CC65__`-only and stay that way. Nothing else
   is expected, but audit for:
   - *multiply/divide:* `randbyte() % (skip+1)`, `speed / divisor`, `speed * multiplier`, and the
     per-frame `bend * BEND_WIDE_FACTOR` in `update_controls`. These are SDCC library calls, cheap at
     this rate.
   - *plain `char` signedness:* the core already runs with signed (gcc on arm64) and unsigned (cc65)
     `char`.
   - *function pointers:* `repl_load_stream`. These are safe while everything is in bank 0+1.
   - *code size:* see risk 2.
4. **`src/c/Makefile`:** add `TARGET=kappa_sm83`. `CC := $(LCC)`, `CFLAGS := -c -msm83:duck -I .`
   (plus `-Wf--opt-code-size`, and `--max-allocs-per-node` tuning), `LINK := $(SDAR)` with `rc`,
   `CONFIG_MK := ../kappa/config.mk`, `DFLAGS := $(KAPPA_DFLAGS)`. SDCC's calling convention changed
   in 4.2 (`__sdcccall(1)`), so the asm drivers either follow it or declare `__sdcccall(0)`.
5. **`MAX_CHANNELS=4` host coverage:** the 5-channel goldens already exercise the loops. Optionally
   add a `CHANNELS=4` host build that runs `test/tmt` (2-channel programs must match their goldens
   unchanged) and checks that `ch4:` reports out of bounds.

No changes are expected to `tiamat.h`, the IL, or the golden files.

## 6. Repo layout, build, emulator and site

### `src/kappa/` (mirrors `src/nes/`)

- `config.mk`, with `KAPPA_DFLAGS`:
  - option A: `-D REPL_BUFFER_COLS=40 -D REPL_BUFFER_ROWS=24 -D REPL_VIEWPORT_ROWS=16`
  - option B: `-D REPL_BUFFER_COLS=32 -D REPL_BUFFER_ROWS=24`
  - and in both: `-D MAX_PROGRAM_SIZE=512 -D MAX_CHANNELS=4 -D __TRACK_ROW_STATUS__ -D REPL_EXAMPLE_LOADER`.
    `REPL_EXAMPLE_LOADER` is only needed if the library moves to a data bank.
- `Makefile`. It writes `build/kappa/kappa.duck` (or `.md2` if banked), `kappa.gb` (the DMG build,
  `-msm83:gb -D KAPPA_DMG`), `soundtest.duck` and `inputtest.duck`. The extension matters: emulators
  pick the mapper from it.
- `main.c`: the main loop, status bar, viewport and cursors. It is Enkidu's `main.c` with the 50 Hz
  logic removed and an optional 60/59.73 Hz tick fraction.
- `screen.c` + `vram.s`: soft-tile text renderer, VBlank/HBlank copy, LYC tile-bank switch, OAM.
- `audio_driver.s` (sdasgb) or `audio_driver.c` first, then moved to asm if needed; `duck_audio.h` /
  `.inc` (register names and value swizzles).
- `keyboard.c`: laptop scancodes → editor keys (German and Spanish tables, remaps, repeat). It uses
  GBDK's `duck/laptop_io.h`, or `laptop_io.s` if bare SDCC.
- `joypad.c`, `example_library.c` (the 7800 library for option A, Enkidu's reflow for option B),
  `soundtest.c`, `inputtest.c` (shows the raw serial packets, scancodes, flags and the P1 bits).
- A `KAPPA` signature string in the ROM, as Enkidu and the 7800 have, for the page to find.

### Top-level build

- `tools.mk`:
  - `GBDK_HOME ?=` (empty means PATH)
  - `LCC ?= $(call tool_path,$(GBDK_BIN),lcc)` and `SDAR ?=` (GBDK ships `sdar` in `bin/`)
  - `local.mk.example` gets a line for them.
  - `check-tools` prints `lcc -v` / `sdcc --version`.
- `Makefile`: `build-kappa-lib` (`$(MAKE) -C src/c build TARGET=kappa_sm83`) and `build-kappa`,
  both added to `build`. `site` copies the ROMs and writes `roms/kappa.json` (the `repl_storage`
  address from GBDK's `.map`/`.noi`, plus buffer size, as `enkidu.nes.json` does).
- CI (`build.yml`): download a **pinned GBDK-2020 release** (Linux x64 tarball) by URL with a SHA-256
  check and cache it, the way `emulatorjs.mk` pins EmulatorJS. Then write `GBDK_HOME` into `local.mk`.
  The latest is GBDK-2020 4.6.0 (Nov 2026, SDCC ~4.6.0 #16705). The laptop headers arrived in 4.4.0
  (May 2025). On the Mac, the user installs GBDK by hand and points `local.mk` at it. Per the repo
  rules, nothing gets downloaded without asking.
- CLAUDE.md, README and `enkidu`-style docs get a KAPPA section when the port lands.

### Toolchain choice

| | GBDK-2020 (`lcc -msm83:duck`) | Bare SDCC (`sdcc -msm83`) |
|---|---|---|
| crt0 / duck boot (entry `$0000`, no header) | Provided | Write our own `crt0.s` and linker args, and run `makebin` without a header |
| Register remap (video, LCDC bits) | `hardware.h` handles it | Write our own `duck.h`/`.inc` |
| Laptop serial (init, keys, RTC, speech, printer) | `duck/laptop_io.h` (4.4.0+) | Port `duck_io` (it is open source) |
| Banking (MD2 `SWITCH_ROM`, `BANKED` trampolines, bankpack) | Provided | Do it by hand |
| DMG build of the same source | One flag (`-msm83:gb`) | More conditional code |
| Dependency | One more SDK (about 30 MB, with its own patched SDCC). Pin a release | SDCC only (Homebrew `sdcc`), but more code in the repo |
| Fit with `tools.mk` | `GBDK_HOME`, like `CC65_BIN` | `SDCC_BIN` |

Recommendation: **GBDK-2020**. It does for this port what cc65's `nes` target did for Enkidu. KAPPA
would use only its crt0, headers, `laptop_io` and banking, and keep its own screen and audio code.

### Emulators and the web page (`site/kappa.html`, `site/js/kappa.js`)

| Emulator | Mega Duck | Laptop / keyboard | Web | Notes |
|---|---|---|---|---|
| [Super Junior SameDuck](https://github.com/bbbbbr/SuperJuniorSameDuck) (bbbbbr's SameBoy fork) | Yes, MBC by extension (`.md0/.md1/.md2/.md20s/.md25s/.bin/.duck`) | **Yes**: keyboard (F12 toggles SDL keyboard emulation, piano keys on Ctrl+F-keys and the number row), RTC, printer, SRAM carts | No, but it has a `libretro` folder from SameBoy | No prebuilt releases. Desktop testing means building it from source (the user's call) |
| [SameDuck libretro core](https://docs.libretro.com/library/sameduck/) (LIJI32's SameBoy branch) | Yes (`.bin`) | Not documented | Not in EmulatorJS | In RetroArch, Batocera and Recalbox |
| MAME | Partial (MBC by hash) | Not documented | MAME has an Emscripten build, but it is heavy | |
| MiSTer / Analogue Pocket openFPGA | Yes (laptop on MiSTer) | MiSTer: laptop support | No | Hardware-like testing |
| EmulatorJS (gambatte) | **No** | No | Yes | Runs only the DMG build |

- **Interim page (phase 6a):** the DMG build (`kappa.gb`) in stock EmulatorJS/gambatte. There is no
  keyboard, so the page "flashes" programs into the editor buffer through
  `EmulatorJSGetMemoryData("RETRO_MEMORY_SYSTEM_RAM")`, as the 7800 page's "Flash to memory" does, and
  sets a "reload" byte the ROM watches. The joypad covers compile, play and examples, and the paddles
  are sliders on the d-pad. Whether gambatte exposes WRAM there needs checking.
- **Full page (phase 6b), like Enkidu's:** fork Super Junior SameDuck. In its libretro frontend, map
  `RETRO_DEVICE_KEYBOARD` to the laptop keyboard device and add a piano-key mapping. Add an
  EmulatorJS build workflow (the `libretro-fceumm` `enkidu` branch's `emulatorjs.yml` is the
  template). Release it as `kappa-v*` and pin it in a `emulatorjs-kappa.mk`. Open points: EmulatorJS
  has no "megaduck" system, so the core is registered under a custom name; and the page needs its own
  remap of PC keys to Duck scancodes for `~ | ^ @`, as `enkidu.js` remaps for Family BASIC.
- **Look:** an original laptop-styled theme. No Mega Duck, Hartung, CEFA or Nintendo marks.

## 7. Phases

0. **Decisions and toolchain.** Answer section 9. Add GBDK to `tools.mk`, `check-tools` and CI.
   Verified by `make check-tools`.
1. **Hello ROM.** `kappa.duck` boots in SameDuck and MiSTer (if available): it clears VRAM after
   `duck_check_model()`, shows the converted 7800 font in option A and B layouts (to judge
   readability), and reads the joypad. Also build `kappa.gb` and check it in gambatte.
2. **Sound test ROM.** `soundtest.duck`: the 4 channels, period tables, wavetables, the noise table,
   the Duck swizzles, and an A/B of the three envelope strategies (hardware, retrigger, zombie).
   Recorded from the emulator and checked with an FFT, as Enkidu was (A4 440 Hz, C1 on the wave
   channel, an arpeggio). Hardware confirmation if a machine is available.
3. **Core under SDCC.** The `platform.h` branch, `TARGET=kappa_sm83`, `libtiamat.a` building. Measure
   code size. If it is over 32 KB in total, switch to MD2 and settle the bank layout (core in bank 1,
   library and tables in data banks via `bank_peek`). `make test-golden` must stay green.
4. **Silent editor.** The main loop, renderer, status bar, cursors and examples, with the joypad as a
   stand-in (A compile, B play, Select next example), as Enkidu's phase 2.
5. **Audio in the editor.** The driver on `update_audio`, `tuning=` per channel, drums, and the
   59.73/60 Hz tick fraction.
6. **Keyboard.** `inputtest.duck` first (raw packets). Then the init and fallback, polling (aim for
   interrupt-driven), German and Spanish tables, remaps for `~ | ^ @`, repeat, the Help overlay, and
   piano keys as `p0`.
7. **Persistence.** Probe the SRAM card, Esc S / Esc L to save and load the buffer, the layout byte.
   Check `.md20s` in SameDuck.
8. **Web page.** 6a (gambatte, DMG build, flashing to RAM) early, then 6b (the SameDuck fork core with
   keyboard). Then `make site` integration and a `kappa.md` that maps the settings to channels.

## 8. Risks

1. **Keyboard protocol.** It is documented from one disassembly and one example, and parts are marked
   "?": the repeat semantics, the scancode gaps, and the German layout. There is a hardware lockup
   below 20 ms between commands, blocking serial I/O, and one key at a time. Only Super Junior
   SameDuck emulates it.
2. **Code size and speed under SDCC sm83.** The cc65 build has about 22 KB of core code and data
   (`tiamat.o` 14.3 KB code, `repl.o` 2 KB, `scales.o` 1.5 KB code + 3.2 KB tables), and sm83 code
   with no index registers may be larger. Past 32 KB, the cart needs MD2 banking. If `tiamat.c` alone
   doesn't fit a 16 KB bank, it needs `BANKED` calls inside the core, which is a core change.
3. **Volume control on the APU.** Retrigger clicks, zombie-mode behavior on a clone, a wave channel
   with only 4 levels, and DAC pops.
4. **Soft-tile text (option A).** The mid-frame LCDC switch's timing has to coexist with the serial
   ISR. VRAM bandwidth makes viewport scrolls and loads slow. A 4-pixel font may be hard to read on
   the real LCD.
5. **No web emulator.** The full page depends on a forked core and an Emscripten build in CI, as
   Enkidu did, plus a custom EmulatorJS core name.
6. **Hardware facts from one source.** Laptop RAM, the panel, gamepad wiring, wave RAM on the Duck,
   SRAM access from a cart, and the cart-launch mechanism are all undocumented or single-source.
7. **Persistence.** It needs a memory card. With no card, a stray SP or pointer into `$A000` hangs
   the laptop.
8. **Tempo.** At 59.73 Hz, one tick per frame plays 0.46% slow. The fix is easy but has to be done
   on purpose.

## 9. Open questions for the user

1. **Toolchain:** GBDK-2020 (recommended) or bare SDCC? Which GBDK release to pin (4.6.0)?
2. **Text grid:** option A (4-pixel font, 40 columns, the 7800's 40×24 buffer and library) or
   option B (8×8 font, 20 visible columns of a 32-column buffer)? B could be the phase-1 MVP either
   way.
3. **Cart format:** plain 32 KB (`.duck`, fits the Inside Gadgets 32 KB flash cart) if it fits, or
   MD2 from the start (picoDuck and larger carts)? Also ship a DMG `.gb` build?
4. **Hardware:** is a real Super Junior (German) or Super QuiQue (Spanish) available for testing?
   Which layout comes first? A memory card?
5. **Persistence:** support the SRAM memory card (explicit save/load), or keep KAPPA RAM-only?
6. **Missing keys:** are the calculator keys (`M-` `~`, `M+` `|`, `MR` `^`, `√` `@`) acceptable, or
   should Help work as a compose prefix?
7. **Piano keys as `p0`:** yes or no? Or as note entry, typing note names into the buffer?
8. **Panning:** all centered, a fixed ch0-left/ch1-right spread, or a setting?
9. **`MAX_PROGRAM_SIZE`:** keep 512 (matches the other carts and goldens) or raise it to 1024, since
   there is room?
10. **Web page order:** the gambatte/DMG interim page first, or go straight to a SameDuck fork core?
11. **4-channel host suite:** is a `CHANNELS=4` smoke run worth adding to `make test-golden`?

## Sources

- [megaduck.dev](https://megaduck.dev/): register remap tables, sound value changes, boot, mappers,
  laptop peripherals, emulator list (bbbbbr; source repo [megaduck-info](https://github.com/bbbbbr/megaduck-info))
- [Mega Duck Quique info (disassembly notes)](https://github.com/bbbbbr/megaduck-quique-disasm/blob/main/docs/Megaduck%20Quique%20info.md):
  serial protocol, keyboard reply, RTC, speech, printer, MD0 banking, cart boot
- [megaduck.dev: Quique gamepad](https://megaduck.dev/docs/Quique_gamepad.html)
- [GBDK-2020 supported consoles](https://gbdk.org/docs/api/docs_supported_consoles.html) (duck platform,
  sound value conversions) and [releases](https://gbdk.org/docs/api/docs_releases.html) (4.4.0 laptop
  headers, 4.6.0 latest)
- GBDK-2020 laptop keyboard example:
  [main.c](https://github.com/gbdk-2020/gbdk-2020/blob/develop/gbdk-lib/examples/megaduck/laptop_keyboard/src/main.c),
  [megaduck_keyboard.c](https://github.com/gbdk-2020/gbdk-2020/blob/develop/gbdk-lib/examples/megaduck/laptop_keyboard/src/megaduck_keyboard.c),
  [megaduck_key2ascii.c](https://github.com/gbdk-2020/gbdk-2020/blob/develop/gbdk-lib/examples/megaduck/laptop_keyboard/src/megaduck_key2ascii.c),
  [duck/laptop_keycodes.h](https://github.com/gbdk-2020/gbdk-2020/blob/develop/gbdk-lib/include/duck/laptop_keycodes.h)
- [Wikipedia: Mega Duck](https://en.wikipedia.org/wiki/Mega_Duck): CPU, clock, RAM, screen, laptop models
- [Pan Docs: audio registers](https://gbdev.io/pandocs/Audio_Registers.html) (Game Boy formulas,
  wave RAM rules); [gbdev wiki: sound hardware, obscure behavior](https://gbdev.gg8.se/wiki/articles/Gameboy_sound_hardware#Obscure_Behavior) (zombie mode)
- [Super Junior SameDuck](https://github.com/bbbbbr/SuperJuniorSameDuck),
  [libretro SameDuck docs](https://docs.libretro.com/library/sameduck/),
  [EmulatorJS cores](https://emulatorjs.org/docs4devs/cores)
- [hUGEDriver MegaDuck port](https://github.com/bbbbbr/hUGEDriver) (register remap in a working driver)
