/* The keyboards: turns the matrix that kbd_scan.s scans into editor keys. Two keyboards share
   the protocol: the Family BASIC keyboard (9 rows) and the Subor keyboard (13 rows, PC-style
   keys). Nothing tells them apart while no key is held, so the editor asks for RETURN, which
   sits at row 0 on one and row 4 on the other, and keeps the answer in the battery RAM
   (kbd_layout). Holding RETURN at power-on forgets it.

   Key index = row * 8 + column * 4 + bit (D1..D4 = 0..3), as kbd_rows packs it.

   Family BASIC:

     row  column 0                   column 1
     0    F8   RETURN  [      ]      KANA    RSHIFT  YEN    STOP
     1    F7   @       :      ;      _       /       -      ^
     2    F6   O       L      K      .       ,       P      0
     3    F5   I       U      J      M       N       9      8
     4    F4   Y       G      H      B       V       7      6
     5    F3   T       R      D      F       C       5      4
     6    F2   W       S      A      X       Z       E      3
     7    F1   ESC     Q      CTR    LSHIFT  GRPH    1      2
     8    CLR  UP      RIGHT  LEFT   DOWN    SPACE   DEL    INS

   Letters type lower case, upper case with SHIFT. The symbols follow the keyboard's JIS legends
   (SHIFT+- is =, SHIFT+^ is ~, SHIFT+: is *, SHIFT+; is +, SHIFT+YEN is |). CTR+2 types @ and
   CTR+- types _: the web page's emulator can't press the @ and _ keys themselves.
   DEL deletes backwards, SHIFT+DEL forwards; INS toggles insert/overwrite. F1 compiles (Esc U),
   F2 and STOP play/pause (Esc P), F3 loads an example (Esc L, then a digit). GRPH, KANA and
   CLR HOME do nothing yet.

   Subor (as FCEUmm's suborkb.c has it):

     row  column 0                   column 1
     0    4    G       F      C      F2      E       5      V
     1    2    D       S      END    F1      W       3      X
     2    INS  BKSP    PGDN   RIGHT  F8      PGUP    DEL    HOME
     3    9    I       L      ,      F5      O       0      .
     4    ]    RETURN  UP     LEFT   F7      [       \      DOWN
     5    Q    CAPS    Z      TAB    ESC     A       1      CTRL
     6    7    Y       K      M      F4      U       8      J
     7    -    ;       '      /      F6      P       =      SHIFT
     8    T    H       N      SPACE  F3      R       6      B
     9    KP6  KPENTER KP4    KP8    KP2     -       -      -
     10   ALT  KP4     KP7    F11    F12     KP1     KP2    KP8
     11   KP-  KP+     KP*    KP9    F10     KP5     KP/    NUMLOCK
     12   `    KP6     PAUSE  SPACE  F9      KP3     KP.    KP0

   The symbols are a US keyboard's. Backspace deletes backwards, Delete forwards, Insert
   toggles insert/overwrite; F1, F2 and F3 as on the Family BASIC keyboard, and PAUSE plays.
   Row 9 repeats keypad keys found in rows 10-12 (FCEUmm notes some boards wire it otherwise),
   so only its KPENTER types, and row 12's second SPACE doesn't. Home, End, Page Up/Down, Tab,
   Caps Lock, Alt and F4-F12 do nothing yet.

   A held key repeats after REPEAT_DELAY frames. */
#include <string.h>
#include "repl.h"
#include "input.h"
#include "screen.h"

#define REPEAT_DELAY    24
#define REPEAT_RATE     4

#define FB_ROWS         9
#define FB_SHIFT_ROW_L  7
#define FB_SHIFT_BIT_L  0x10    // LSHIFT: row 7, column 1, D1
#define FB_SHIFT_ROW_R  0
#define FB_SHIFT_BIT_R  0x20    // RSHIFT: row 0, column 1, D2
#define FB_CTRL_ROW     7
#define FB_CTRL_BIT     0x08    // CTR: row 7, column 0, D4
#define FB_RETURN       (0 * 8 + 1)

#define SB_ROWS         13
#define SB_SHIFT_ROW    7
#define SB_SHIFT_BIT    0x80    // SHIFT: row 7, column 1, D4
#define SB_CTRL_ROW     5
#define SB_CTRL_BIT     0x80    // CTRL: row 5, column 1, D4
#define SB_RETURN       (4 * 8 + 1)

/* codes from 0x80 are commands; 0 is no key */
#define K_COMPILE       0x81
#define K_PLAY          0x82
#define K_INSERT        0x83
#define K_LOAD          0x84

/* the key tables live in the example bank (PRG bank 0, mapped in only for bank_peek): a key
   press reads one entry */
#pragma rodata-name (push, "EXAMPLES")

static const uint8_t FB_KEYS[FB_ROWS * 8] = {
    /* 0 */ 0, KEY_RETURN, '[', ']',   0, 0, '\\', K_PLAY,
    /* 1 */ 0, '@', ':', ';',   '_', '/', '-', '^',
    /* 2 */ 0, 'o', 'l', 'k',   '.', ',', 'p', '0',
    /* 3 */ 0, 'i', 'u', 'j',   'm', 'n', '9', '8',
    /* 4 */ 0, 'y', 'g', 'h',   'b', 'v', '7', '6',
    /* 5 */ K_LOAD, 't', 'r', 'd',   'f', 'c', '5', '4',
    /* 6 */ K_PLAY, 'w', 's', 'a',   'x', 'z', 'e', '3',
    /* 7 */ K_COMPILE, KEY_ESCAPE, 'q', 0,   0, 0, '1', '2',
    /* 8 */ 0, KEY_UPARROW, KEY_RIGHTARROW, KEY_LEFTARROW,
            KEY_DOWNARROW, ' ', KEY_BACKSPACE, K_INSERT,
};

static const uint8_t FB_SHIFTED[FB_ROWS * 8] = {
    /* 0 */ 0, KEY_RETURN, '{', '}',   0, 0, '|', K_PLAY,
    /* 1 */ 0, '`', '*', '+',   '_', '?', '=', '~',
    /* 2 */ 0, 'O', 'L', 'K',   '>', '<', 'P', 0,
    /* 3 */ 0, 'I', 'U', 'J',   'M', 'N', ')', '(',
    /* 4 */ 0, 'Y', 'G', 'H',   'B', 'V', '\'', '&',
    /* 5 */ K_LOAD, 'T', 'R', 'D',   'F', 'C', '%', '$',
    /* 6 */ K_PLAY, 'W', 'S', 'A',   'X', 'Z', 'E', '#',
    /* 7 */ K_COMPILE, KEY_ESCAPE, 'Q', 0,   0, 0, '!', '"',
    /* 8 */ 0, KEY_UPARROW, KEY_RIGHTARROW, KEY_LEFTARROW,
            KEY_DOWNARROW, ' ', KEY_DELETE, K_INSERT,
};

static const uint8_t SB_KEYS[SB_ROWS * 8] = {
    /* 0 */ '4', 'g', 'f', 'c',   K_PLAY, 'e', '5', 'v',
    /* 1 */ '2', 'd', 's', 0,   K_COMPILE, 'w', '3', 'x',
    /* 2 */ K_INSERT, KEY_BACKSPACE, 0, KEY_RIGHTARROW,   0, 0, KEY_DELETE, 0,
    /* 3 */ '9', 'i', 'l', ',',   0, 'o', '0', '.',
    /* 4 */ ']', KEY_RETURN, KEY_UPARROW, KEY_LEFTARROW,   0, '[', '\\', KEY_DOWNARROW,
    /* 5 */ 'q', 0, 'z', 0,   KEY_ESCAPE, 'a', '1', 0,
    /* 6 */ '7', 'y', 'k', 'm',   0, 'u', '8', 'j',
    /* 7 */ '-', ';', '\'', '/',   0, 'p', '=', 0,
    /* 8 */ 't', 'h', 'n', ' ',   K_LOAD, 'r', '6', 'b',
    /* 9 */ 0, KEY_RETURN, 0, 0,   0, 0, 0, 0,
    /* 10 */ 0, '4', '7', 0,   0, '1', '2', '8',
    /* 11 */ '-', '+', '*', '9',   0, '5', '/', 0,
    /* 12 */ '`', '6', K_PLAY, 0,   0, '3', '.', '0',
};

static const uint8_t SB_SHIFTED[SB_ROWS * 8] = {
    /* 0 */ '$', 'G', 'F', 'C',   K_PLAY, 'E', '%', 'V',
    /* 1 */ '@', 'D', 'S', 0,   K_COMPILE, 'W', '#', 'X',
    /* 2 */ K_INSERT, KEY_BACKSPACE, 0, KEY_RIGHTARROW,   0, 0, KEY_DELETE, 0,
    /* 3 */ '(', 'I', 'L', '<',   0, 'O', ')', '>',
    /* 4 */ '}', KEY_RETURN, KEY_UPARROW, KEY_LEFTARROW,   0, '{', '|', KEY_DOWNARROW,
    /* 5 */ 'Q', 0, 'Z', 0,   KEY_ESCAPE, 'A', '!', 0,
    /* 6 */ '&', 'Y', 'K', 'M',   0, 'U', '*', 'J',
    /* 7 */ '_', ':', '"', '?',   0, 'P', '+', 0,
    /* 8 */ 'T', 'H', 'N', ' ',   K_LOAD, 'R', '^', 'B',
    /* 9 */ 0, KEY_RETURN, 0, 0,   0, 0, 0, 0,
    /* 10 */ 0, '4', '7', 0,   0, '1', '2', '8',
    /* 11 */ '-', '+', '*', '9',   0, '5', '/', 0,
    /* 12 */ '~', '6', K_PLAY, 0,   0, '3', '.', '0',
};

#pragma rodata-name (pop)

#pragma bss-name (push, "CART")
uint8_t kbd_layout;             // battery RAM: KBD_LAYOUT_FAMILY, KBD_LAYOUT_SUBOR or not known
#pragma bss-name (pop)

static uint8_t kbd_prev[KBD_MAX_ROWS];
static uint8_t kbd_seen;        // 1 once a keyboard has answered: the power-on check is done
static uint8_t repeat_key;      // the last key typed, while it's held; 0 if none
static uint8_t repeat_index;
static uint8_t repeat_timer;
uint8_t keyboard_present;

static uint8_t key_for(uint8_t index) {
    if (kbd_layout == KBD_LAYOUT_SUBOR) {
        if (kbd_rows[SB_CTRL_ROW] & SB_CTRL_BIT) {
            return 0;
        }
        return bank_peek((kbd_rows[SB_SHIFT_ROW] & SB_SHIFT_BIT) ? &SB_SHIFTED[index] : &SB_KEYS[index]);
    }
    if (kbd_layout != KBD_LAYOUT_FAMILY) {
        // not known yet: RETURN says which keyboard it is, and types nothing
        if (index == FB_RETURN) {
            kbd_layout = KBD_LAYOUT_FAMILY;
        } else if (index == SB_RETURN) {
            kbd_layout = KBD_LAYOUT_SUBOR;
        }
        return 0;
    }
    if (kbd_rows[FB_CTRL_ROW] & FB_CTRL_BIT) {
        if (index == 7 * 8 + 7) return '@';     // CTR+2
        if (index == 1 * 8 + 6) return '_';     // CTR+-
        return 0;
    }
    if ((kbd_rows[FB_SHIFT_ROW_L] & FB_SHIFT_BIT_L) || (kbd_rows[FB_SHIFT_ROW_R] & FB_SHIFT_BIT_R)) {
        return bank_peek(&FB_SHIFTED[index]);
    }
    return bank_peek(&FB_KEYS[index]);
}

/* RETURN, by its place on either keyboard */
static uint8_t return_held(void) {
    return (kbd_rows[FB_RETURN >> 3] & (1 << (FB_RETURN & 7)))
        || (kbd_rows[SB_RETURN >> 3] & (1 << (SB_RETURN & 7)));
}

static void type_key(uint8_t key) {
    switch (key) {
        case K_COMPILE: push_command('u'); break;
        case K_PLAY:    push_command('p'); break;
        case K_INSERT:  push_command('i'); break;
        case K_LOAD:    push_command('l'); break;
        default:        push_key(key); break;
    }
}

void poll_keyboard(void) {
    uint8_t row;
    uint8_t now;
    uint8_t pressed;
    uint8_t bit;
    uint8_t index;
    uint8_t key;
    uint8_t rows = kbd_layout == KBD_LAYOUT_SUBOR ? SB_ROWS : FB_ROWS;

    keyboard_present = read_keyboard(rows);
    if (!keyboard_present) {
        return;
    }
    if (!kbd_seen) {
        // the first scan with a keyboard: RETURN held forgets which keyboard it is, and keys
        // already held don't type
        kbd_seen = 1;
        if (return_held()) {
            kbd_layout = 0;
        }
        memcpy(kbd_prev, kbd_rows, rows);
        return;
    }

    for (row = 0; row < rows; row++) {
        now = kbd_rows[row];
        pressed = now & ~kbd_prev[row];
        kbd_prev[row] = now;
        if (!pressed) {
            continue;
        }
        index = row << 3;
        for (bit = 1; bit; bit <<= 1, index++) {
            if (pressed & bit) {
                key = key_for(index);
                if (key) {
                    type_key(key);
                    // commands don't repeat
                    repeat_key = key < 0x80 ? key : 0;
                    repeat_index = index;
                    repeat_timer = REPEAT_DELAY;
                }
            }
        }
    }

    if (repeat_key) {
        if (!(kbd_rows[repeat_index >> 3] & (1 << (repeat_index & 7)))) {
            repeat_key = 0; // let go
        } else if (--repeat_timer == 0) {
            push_key(repeat_key);
            repeat_timer = REPEAT_RATE;
        }
    }
}
