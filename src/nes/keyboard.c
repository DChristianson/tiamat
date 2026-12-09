/* Family BASIC keyboard: turns the matrix that kbd_scan.s scans into editor keys.

   Key index = row * 8 + column * 4 + bit (D1..D4 = 0..3), as kbd_rows packs it:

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
   CLR HOME do nothing yet. A held key repeats after REPEAT_DELAY frames. */
#include "repl.h"
#include "input.h"

#define REPEAT_DELAY    24
#define REPEAT_RATE     4

#define SHIFT_ROW_L     7
#define SHIFT_BIT_L     0x10    // LSHIFT: row 7, column 1, D1
#define SHIFT_ROW_R     0
#define SHIFT_BIT_R     0x20    // RSHIFT: row 0, column 1, D2
#define CTRL_ROW        7
#define CTRL_BIT        0x08    // CTR: row 7, column 0, D4

/* codes from 0x80 are commands; 0 is no key */
#define K_COMPILE       0x81
#define K_PLAY          0x82
#define K_INSERT        0x83
#define K_LOAD          0x84

static const uint8_t KEYS[72] = {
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

static const uint8_t SHIFTED[72] = {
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

static uint8_t kbd_prev[9];
static uint8_t repeat_key;      // the last key typed, while it's held; 0 if none
static uint8_t repeat_index;
static uint8_t repeat_timer;
uint8_t keyboard_present;

static uint8_t key_for(uint8_t index) {
    if (kbd_rows[CTRL_ROW] & CTRL_BIT) {
        if (index == 7 * 8 + 7) return '@';     // CTR+2
        if (index == 1 * 8 + 6) return '_';     // CTR+-
        return 0;
    }
    if ((kbd_rows[SHIFT_ROW_L] & SHIFT_BIT_L) || (kbd_rows[SHIFT_ROW_R] & SHIFT_BIT_R)) {
        return SHIFTED[index];
    }
    return KEYS[index];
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

    keyboard_present = read_keyboard();

    for (row = 0; row < 9; row++) {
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
