#ifndef ENKIDU_SCREEN_H
#define ENKIDU_SCREEN_H

#include <stdint.h>

/* Screen layout (32 x 30 tiles; emulators and TVs usually hide the top and bottom rows):
     rows 0-1    blank
     rows 2-25   the editor buffer, REPL_BUFFER_ROWS rows
     rows 26-27  the status bar (background palette 1, set in crt0.s)
   nes.inc has the assembly side of this. */
#define SCREEN_TEXT_ROW     2
#define SCREEN_STATUS_ROW   26
#define SCREEN_COLS         32

/* Each frame the NMI copies VRAM_SLOTS rows of VRAM_SLOT_COLS tiles from vram_buf to the
   nametable addresses in vram_addr_hi/lo, but only when vram_ready is set; it clears it.
   Slots 0 and 1 carry editor rows, 2 and 3 the status bar. */
#define VRAM_SLOTS          4
#define VRAM_SLOT_COLS      32

extern uint8_t vram_buf[VRAM_SLOTS * VRAM_SLOT_COLS];
extern uint8_t vram_addr_hi[VRAM_SLOTS];
extern uint8_t vram_addr_lo[VRAM_SLOTS];
extern uint8_t vram_ready;
extern uint8_t nmi_count;
#pragma zpsym("vram_ready")
#pragma zpsym("nmi_count")

/* sprite page, copied to OAM every NMI: 64 x (y, tile, attributes, x) */
extern uint8_t oam[256];

/* the byte at addr in the example bank (PRG bank 0, mapped at $8000 for the read) */
uint8_t __fastcall__ bank_peek(const void *addr);

/* joypad 1 (or a Famicom expansion joypad): A B Select Start Up Down Left Right, bits 7..0.
   Also reads an Arkanoid Vaus on each NES port into vaus[0] and vaus[1]: about $62..$F2, or
   $FF for a port without one (nmi.s) */
uint8_t read_controllers(void);
extern uint8_t vaus[2];
#pragma zpsym("vaus")

/* sets global_inputs[i] from a Vaus on NES port i+1, if it has one, and returns the d-pad bits
   those paddles no longer take (PAD_LEFT | PAD_RIGHT for port 1, PAD_UP | PAD_DOWN for port 2).
   Call it after read_controllers */
uint8_t read_vaus(void);

#define PAD_A       0x80
#define PAD_B       0x40
#define PAD_SELECT  0x20
#define PAD_START   0x10
#define PAD_UP      0x08
#define PAD_DOWN    0x04
#define PAD_LEFT    0x02
#define PAD_RIGHT   0x01

#endif /* ENKIDU_SCREEN_H */
