#ifndef ENKIDU_INPUT_H
#define ENKIDU_INPUT_H

#include <stdint.h>

/* main.c: the editor's key queue */
void push_key(uint8_t key);
void push_command(uint8_t command);     // Esc, then command

/* keyboard.c: the Family BASIC keyboard, polled once a frame */
void poll_keyboard(void);
extern uint8_t keyboard_present;

/* kbd_scan.s */
uint8_t read_keyboard(void);            // 1 if a keyboard answered
extern uint8_t kbd_rows[9];             // per row: column 0 D1-D4 in bits 0-3, column 1 in 4-7

#endif /* ENKIDU_INPUT_H */
