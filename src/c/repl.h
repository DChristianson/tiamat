#ifndef REPL_H
#define REPL_H

#include <stdint.h>
#include <stdbool.h>

/* Configurable buffer size; can be overridden via compiler -D flags */
#ifndef REPL_DISPLAY_ROWS
#define REPL_DISPLAY_ROWS 14
#endif
#ifndef REPL_DISPLAY_COLS
#define REPL_DISPLAY_COLS 36
#endif
#ifndef REPL_BUFFER_SIZE
#define REPL_BUFFER_SIZE REPL_DISPLAY_COLS * REPL_DISPLAY_ROWS
#endif


/* Contiguous storage and runtime pointers */
extern int cursor_row;
extern int cursor_col;
extern int editor_mode;

extern uint8_t update; // 0=edit; 1=update/compile;
extern uint8_t play; // 0=pause; 1=play; 

extern uint8_t repl_storage[REPL_BUFFER_SIZE + 1];
extern uint8_t row_status[REPL_DISPLAY_ROWS];

/* Initialize editor (clears buffer, resets cursor and mode) */
void repl_init(void);

/* Get / set character at row/col (returns 0 for out-of-bounds) */
uint8_t repl_get_char(int r, int c);
void repl_set_char(int r, int c, uint8_t ch);

/* Cursor control */
void repl_set_cursor(int r, int c);
void repl_process_key(uint8_t key);


#endif /* REPL_H */
