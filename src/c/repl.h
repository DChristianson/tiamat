#ifndef REPL_H
#define REPL_H

#include "platform.h"

/* 
  KeyPortari Ascii key codes 
  see: https://github.com/Al-Nafuur/KeyPortari/blob/main/PS2Keymaps.h
*/

#define KEY_TAB              9
#define KEY_RETURN          13
#define KEY_BACKSPACE        8
#define KEY_ESCAPE          27
#define KEY_DELETE         127
#define KEY_HOME             2
#define KEY_END              3
#define KEY_PAGEUP          25
#define KEY_PAGEDOWN        26
#define KEY_UPARROW         11
#define KEY_LEFTARROW        4
#define KEY_DOWNARROW       10
#define KEY_RIGHTARROW      21

typedef struct __PACKED__ {
    int8_t row;
    int8_t col;
} Cursor;

/* Contiguous storage and runtime pointers */
extern int8_t viewport_top_row;
extern int8_t viewport_bottom_row;

extern Cursor repl_cursor;

extern uint8_t editor_mode;
extern uint8_t editor_command;

#define MF_ESCAPE  0x80
#define MF_UPDATE  0x40
#define MF_SWAP    0x20
#define MF_PLAY    0x10
#define MF_LOAD    0x08
#define MF_INSERT  0x01

/* Esc L 0-9 loads one of these example programs (example_library.c in each frontend) */
#define EXAMPLE_LIBRARY_SIZE 10


#ifdef __CC65__

#define toggle_mode(flag)   editor_mode = editor_mode ^ flag
#define set_mode(flag)      editor_mode = editor_mode | flag
#define clear_mode(flag)    editor_mode = editor_mode & ~flag
#define test_mode(flag)     (editor_mode & flag)

#else

static inline uint8_t toggle_mode(uint8_t flag) {
    return editor_mode = editor_mode ^ flag;
}

static inline uint8_t set_mode(uint8_t flag) {
    return editor_mode = editor_mode | flag;
}

static inline uint8_t clear_mode(uint8_t flag) {
    return editor_mode = editor_mode & ~flag;
}

static inline uint8_t test_mode(uint8_t flag) {
    return editor_mode & flag;
}

#endif

extern uint8_t repl_storage[REPL_BUFFER_SIZE + 1];
extern uint8_t repl_index[SOURCE_INDEX_SIZE];
extern uint8_t row_status[REPL_BUFFER_ROWS];

/* Initialize editor (clears buffer, resets cursor and mode) */
void repl_init(void);
void repl_reset(void);

/* Get / set character at row/col (no bounds check) */
uint8_t repl_get_char(int8_t r, int8_t c);
void repl_set_char(int8_t r, int8_t c, uint8_t ch);

/* Cursor control */
void repl_set_cursor(int8_t r, int8_t c);
void repl_process_key(uint8_t key);
void repl_load_data(const char *data);
/* type keys from next_key() into the editor until it returns 0 */
void repl_load_stream(uint8_t (*next_key)(void));

/* Provided by each platform */
#ifdef REPL_EXAMPLE_LOADER
/* a library the editor can't read through a pointer (the NES keeps it in a ROM bank):
   repl_example_open starts reading entry index (0 if it is empty), repl_example_next reads
   its next character (0 at the end) */
uint8_t repl_example_open(uint8_t index);
uint8_t repl_example_next(void);
#else
extern const char *example_library[EXAMPLE_LIBRARY_SIZE];
#endif
void refresh_source_display(void);

#endif /* REPL_H */
