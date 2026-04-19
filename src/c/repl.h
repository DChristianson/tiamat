#ifndef REPL_H
#define REPL_H

#include "platform.h"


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

#define REPL_LIBRARY_SIZE 10
extern const uint8_t* example_library[REPL_LIBRARY_SIZE];

/* Stella+KeyPortari key codes */
#define KEY_TAB              9
#define KEY_RETURN          13
#define KEY_BACKSPACE      127
#define KEY_ESCAPE          27
#define KEY_DELETE         127
#define KEY_HOME             2
#define KEY_END              3
#define KEY_PAGEUP          25
#define KEY_PAGEDOWN        26
#define KEY_UPARROW         11
#define KEY_LEFTARROW        8
#define KEY_DOWNARROW       10
#define KEY_RIGHTARROW      21

/* Contiguous storage and runtime pointers */
extern int cursor_row;
extern int cursor_col;

extern uint8_t editor_mode;

#define MF_ESCAPE  0x80
#define MF_UPDATE  0x40
#define MF_SWAP    0x20
#define MF_PLAY    0x10
#define MF_LOAD    0x08
#define MF_INSERT  0x01


#ifdef __CC65__

#define toggle_mode(flag)   editor_mode = editor_mode ^ flag
#define set_mode(flag)      editor_mode = editor_mode | flag
#define clear_mode(flag)    editor_mode = editor_mode & ~flag
#define test_mode(flag)     (editor_mode & flag)

#else

inline uint8_t toggle_mode(uint8_t flag) {
    return editor_mode = editor_mode ^ flag;
}

inline uint8_t set_mode(uint8_t flag) {
    return editor_mode = editor_mode | flag;
}

inline uint8_t clear_mode(uint8_t flag) {
    return editor_mode = editor_mode & ~flag;
}

inline uint8_t test_mode(uint8_t flag) {
    return editor_mode & flag;
}

#endif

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
void repl_load_data(const uint8_t *data);

#endif /* REPL_H */
