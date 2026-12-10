#ifndef ENKIDU_INPUT_H
#define ENKIDU_INPUT_H

#include <stdint.h>

/* main.c: the editor's key queue */
void push_key(uint8_t key);
void push_command(uint8_t command);     // Esc, then command

/* keyboard.c: the Family BASIC or Subor keyboard, polled once a frame */
void poll_keyboard(void);
extern uint8_t keyboard_present;

/* which keyboard: kept in the battery RAM, so it is asked for once (keyboard.c) */
#define KBD_LAYOUT_FAMILY   'F'
#define KBD_LAYOUT_SUBOR    'S'
extern uint8_t kbd_layout;              // anything else: not known yet

/* kbd_scan.s */
#define KBD_MAX_ROWS        13
uint8_t __fastcall__ read_keyboard(uint8_t rows); // 1 if a keyboard answered
extern uint8_t kbd_rows[KBD_MAX_ROWS];  // per row: column 0 D1-D4 in bits 0-3, column 1 in 4-7

#endif /* ENKIDU_INPUT_H */
