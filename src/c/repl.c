
#include "repl.h"

extern void reset_compiler_state(void);

/* Contiguous storage and runtime pointers */
#ifndef __CC65__
uint8_t repl_storage[REPL_BUFFER_SIZE + 1]; /* +1 to ensure null termination for string ops */
uint8_t repl_index[SOURCE_INDEX_SIZE]; /* index for source positions */
#endif
#ifdef __TRACK_ROW_STATUS__
uint8_t row_status[REPL_BUFFER_ROWS];
#endif

/* Pointer to start of current line */
uint8_t *current_line;

int8_t viewport_top_row;
int8_t viewport_bottom_row;

Cursor repl_cursor;
uint8_t editor_mode = 0;
uint8_t editor_command = 0;

/* Initialize editor buffer (fills with spaces) */
void repl_init(void)
{
    memset(repl_storage, ' ', (size_t)REPL_BUFFER_ROWS * (size_t)REPL_BUFFER_COLS);
    repl_storage[REPL_BUFFER_SIZE] = 0; /* ends the source: the compiler reads the whole buffer up to it */
    repl_reset();
}

/* Reset the editor around the text already in the buffer (a battery-backed buffer kept at
   power-on): cursor home, insert mode, every row to redraw */
void repl_reset(void)
{
    memset(repl_index, 0, SOURCE_INDEX_SIZE);
#ifdef __TRACK_ROW_STATUS__
    memset(row_status, 1, (size_t)REPL_BUFFER_ROWS); /* every row to redraw */
#endif
    current_line = repl_storage;
    viewport_top_row = 0;
    viewport_bottom_row = REPL_VIEWPORT_ROWS - 1;
    repl_cursor.row = 0;
    repl_cursor.col = 0;
    editor_mode = MF_INSERT; /* insert by default; also stops playback */
}

static inline int16_t repl_display_index(int8_t r, int8_t c)
{
    return r * REPL_BUFFER_COLS + c;
}

/* Return pointer to cell at row r, col c relative to logical buffer start */
static inline uint8_t *repl_cell_ptr(int8_t r, int8_t c)
{
    return repl_storage + repl_display_index(r, c);
}

/* Get character at (r,c); no bounds check. */
uint8_t repl_get_char(int8_t r, int8_t c)
{
    return *repl_cell_ptr(r, c);
}

/* Set character at (r,c); no bounds check. */
void repl_set_char(int8_t r, int8_t c, uint8_t ch)
{
    *repl_cell_ptr(r, c) = ch;
#ifdef __TRACK_ROW_STATUS__
    *(row_status + r) = 1; /* mark row as modified */
#endif
}

/* Move cursor; clamps to buffer. */
void repl_set_cursor(int8_t r, int8_t c)
{
    if (r < 0) r = 0;
    if (c < 0) c = 0;
    if (r >= REPL_BUFFER_ROWS) r = REPL_BUFFER_ROWS - 1;
    if (c >= REPL_BUFFER_COLS) c = REPL_BUFFER_COLS - 1;
    repl_cursor.row = r;
    repl_cursor.col = c;
    /* update viewport top */
    if (repl_cursor.row < viewport_top_row) {
        viewport_top_row = repl_cursor.row;
        viewport_bottom_row = viewport_top_row + REPL_VIEWPORT_ROWS - 1;
    } else if (repl_cursor.row >= viewport_bottom_row) {
        viewport_top_row = repl_cursor.row - REPL_VIEWPORT_ROWS + 1;
        viewport_bottom_row = repl_cursor.row;
    }
    /* update line pointer to start of the cursor's row */
    current_line = repl_storage + repl_display_index(repl_cursor.row, 0);
}

/* advance cursor right, wrapping to next line when needed. */
static void repl_advance_cursor(void)
{
    if (repl_cursor.col < REPL_BUFFER_COLS - 1) {
        repl_cursor.col++;
    } else if (repl_cursor.row < REPL_BUFFER_ROWS - 1) {
        repl_set_cursor(repl_cursor.row + 1, 0);
    }
}

/* Forward delete character at cursor: shift remainder of the row left and fill with space. */
static void repl_forward_delete_at_cursor(void)
{
    // move characters left from cursor to end of row
    // note this requires optimization turned off
    uint8_t *startp;
    int8_t x;
    startp = repl_cell_ptr(repl_cursor.row, repl_cursor.col);
    x = REPL_BUFFER_COLS - repl_cursor.col - 1;
    while (x--) {
        *startp = *(startp + 1);
        startp++;
    }
    *startp = ' ';
#ifdef __TRACK_ROW_STATUS__
    *(row_status + repl_cursor.row) = 1; /* mark row as modified */
#endif
}

/* Backward delete character at cursor: shift remainder of the row left and fill with space. */
static void repl_backward_delete_at_cursor(void)
{
    // move characters left from one position before cursor to end of row
    // note this requires optimization turned off
    uint8_t *startp;
    int8_t x;
    if (repl_cursor.col <= 0) return; /* nothing to delete if at start of row */
    startp = repl_cell_ptr(repl_cursor.row, repl_cursor.col - 1);
    x = REPL_BUFFER_COLS - repl_cursor.col;
    while (x--) {
        *startp = *(startp + 1);
        startp++;
    }
    *startp = ' ';
#ifdef __TRACK_ROW_STATUS__
    *(row_status + repl_cursor.row) = 1; /* mark row as modified */
#endif
    repl_set_cursor(repl_cursor.row, repl_cursor.col - 1);
}


/* Insert character at cursor: shift remainder of the row right (dropping last), place ch. */
static void repl_insert_at_cursor(uint8_t ch)
{
    // move characters right from cursor to end of row
    // note this requires optimization turned off
    uint8_t *endp;
    int8_t x;
    endp = repl_cell_ptr(repl_cursor.row, REPL_BUFFER_COLS - 1);
    x = REPL_BUFFER_COLS - repl_cursor.col - 1;
    while (x--) {
        *endp = *(endp - 1);
        endp--;
    }
    *endp = ch;
#ifdef __TRACK_ROW_STATUS__
    *(row_status + repl_cursor.row) = 1; /* mark row as modified */
#endif
}

/* Handle inserting a linefeed at the cursor: split the current line.
   Characters after the cursor (columns c+1..end) are moved to the start
   of the next line. Lines below are shifted down to make room; the last
   row is dropped if necessary.
*/
static void repl_linefeed_at_cursor(void)
{
    uint8_t suffix_len;
    int8_t i;
    uint8_t *nextrow;

    if (repl_cursor.row < 0 || repl_cursor.row >= REPL_BUFFER_ROWS || repl_cursor.col < 0 || repl_cursor.col >= REPL_BUFFER_COLS) return;

 
    /* If not last row, shift rows down to make room for a new row at r+1 */
    if (repl_cursor.row < REPL_BUFFER_ROWS - 1) {
        /* move rows down: from bottom-1 down to r+1 */
        for (i = REPL_BUFFER_ROWS - 2; i >= repl_cursor.row + 1; --i) {
            uint8_t *dst = repl_cell_ptr(i + 1, 0);
            uint8_t *src = repl_cell_ptr(i, 0);
            memcpy(dst, src, (size_t)REPL_BUFFER_COLS);
#ifdef __TRACK_ROW_STATUS__
            *(row_status + i + 1) = 1; /* mark row as modified */
#endif
        }

#ifdef __TRACK_ROW_STATUS__
        *(row_status + repl_cursor.row + 1) = 1; /* mark row as modified */
#endif
        
        /* fill new row r+1 with spaces, then copy suffix into it */
        nextrow = repl_cell_ptr(repl_cursor.row + 1, 0);
        memset(nextrow, ' ', REPL_BUFFER_COLS);
        suffix_len = REPL_BUFFER_COLS - (repl_cursor.col + 1);
        if (suffix_len > 0) {
            memcpy(nextrow, repl_cell_ptr(repl_cursor.row, repl_cursor.col + 1), suffix_len);
        }
    }

    /* Clear the suffix in the current row (positions c+1..end) */
    suffix_len = REPL_BUFFER_COLS - (repl_cursor.col + 1);
    if (suffix_len > 0) {
        memset(repl_cell_ptr(repl_cursor.row, repl_cursor.col + 1), ' ', suffix_len);
    }
#ifdef __TRACK_ROW_STATUS__
    *(row_status + repl_cursor.row) = 1; /* mark row as modified */
#endif

    /* Move cursor to start of next line (or stay on last row if no room) */
    if (repl_cursor.row < REPL_BUFFER_ROWS - 1) {
        repl_cursor.row = repl_cursor.row + 1;
    }
    repl_cursor.col = 0;

}

/* Handle deleting the current line.
*/
static void repl_delete_line(void)
{
    uint8_t *dst;
    uint8_t *src;
    int8_t i;

    /* If not last row, shift rows up */
    if (repl_cursor.row < REPL_BUFFER_ROWS - 1) {
        /* move rows up: from next to current */
        for (i = repl_cursor.row; i < REPL_BUFFER_ROWS - 1; i++) {
            dst = repl_cell_ptr(i, 0);
            src = repl_cell_ptr(i + 1, 0);
            memcpy(dst, src, (size_t)REPL_BUFFER_COLS);
#ifdef __TRACK_ROW_STATUS__
            *(row_status + i) = 1; /* mark row as modified */
#endif
        }
    }
    /* fill last row with spaces */
    memset(repl_cell_ptr(REPL_BUFFER_ROWS - 1, 0), ' ', REPL_BUFFER_COLS);
#ifdef __TRACK_ROW_STATUS__
    *(row_status + REPL_BUFFER_ROWS - 1) = 1; /* mark last row as modified */
#endif
}

/* Process a single-byte keypress at current cursor location.
   Behavior:
   - While a library load or escape command is pending, the key completes it.
   - Arrow keys, escape, backspace, delete and return edit or move the cursor.
   - Otherwise the key is inserted in insert mode (the default), else it overwrites.
   After a normal character action the cursor advances one cell (wraps lines).
*/
void repl_process_key(uint8_t key)
{
    uint8_t index;
    if (key == 0) return; /* no-op */
    if (test_mode(MF_LOAD)) {
        clear_mode(MF_LOAD);
        if (key >= '0' && key <= '9') {
            index = key - '0';
#ifdef REPL_EXAMPLE_LOADER
            if (index >= EXAMPLE_LIBRARY_SIZE || !repl_example_open(index)) return;
            repl_init(); /* stops playback */
            repl_load_stream(repl_example_next);
#else
            if (index >= EXAMPLE_LIBRARY_SIZE || !example_library[index]) return;
            repl_init(); /* stops playback */
            repl_load_data(example_library[index]);
#endif
        }
        return;
    }
    
    if (test_mode(MF_ESCAPE)) {
        if (editor_command == 'd') {
            /* Delete the line only on a second 'd'; any other key cancels. */
            clear_mode(MF_ESCAPE);
            editor_command = 0;
            if (key == 'd' || key == 'D') {
                repl_delete_line();
            }
            return;
        }
        if (editor_command == 'c') {
            /* Clear the whole buffer only on a second 'c'; any other key cancels. */
            clear_mode(MF_ESCAPE);
            editor_command = 0;
            if (key == 'c' || key == 'C') {
                index = editor_mode; /* keep insert/overwrite across the clear */
                repl_init();
                editor_mode = index;
                refresh_source_display();
            }
            return;
        }
        /* In escape mode, keys are commands. */
        clear_mode(MF_ESCAPE); /* turn off escape mode after processing one command */
        editor_command = key;
        switch (key) {
            case 'U':
            case 'u':
                // update
                if (!test_mode(MF_UPDATE)) {
                    // set up tiamat compile
                    reset_compiler_state();
                    clear_mode(MF_SWAP);
                    set_mode(MF_UPDATE);
                }
                return;

            case 'P':
            case 'p':
                // play/pause
                toggle_mode(MF_PLAY);
                return;

            case 'R':
            case 'r':
                // refresh display
                refresh_source_display();
                return;

            case 'I':
            case 'i':
                // toggle insert mode
                toggle_mode(MF_INSERT);
                return;

            case 'D':
            case 'd':
                // delete current line
                // await confirmation (second 'd') to avoid accidents
                editor_command = 'd';
                set_mode(MF_ESCAPE);
                return;

            case 'C':
            case 'c':
                // clear the whole buffer
                // await confirmation (second 'c') to avoid accidents
                editor_command = 'c';
                set_mode(MF_ESCAPE);
                return;

            case 'L':
            case 'l':
                // read library entry
                set_mode(MF_LOAD);
                return;

            default:
                return; /* unrecognized command: no-op */
        }
    }

    switch (key) {
        case KEY_UPARROW:
            repl_set_cursor(repl_cursor.row - 1, repl_cursor.col);
            return;

        case KEY_LEFTARROW:
            repl_set_cursor(repl_cursor.row, repl_cursor.col - 1);
            return;

        case KEY_DOWNARROW:
            repl_set_cursor(repl_cursor.row + 1, repl_cursor.col);
            return;

        case KEY_RIGHTARROW:
            repl_set_cursor(repl_cursor.row, repl_cursor.col + 1);
            return;

        case KEY_ESCAPE:
            set_mode(MF_ESCAPE);
            return;

        case KEY_BACKSPACE:
            repl_backward_delete_at_cursor();
            return;

        case KEY_DELETE:
            repl_forward_delete_at_cursor();
            return;

        case KEY_RETURN: 
            /* Linefeed: split current line */
            repl_linefeed_at_cursor();
            return;

        default:
            if (test_mode(MF_INSERT)) {
                repl_insert_at_cursor(key);
            } else {
                repl_set_char(repl_cursor.row, repl_cursor.col, key);
            }
            break;
    }

    repl_advance_cursor();
}

void repl_load_stream(uint8_t (*next_key)(void)) {
    uint8_t key;
    uint8_t mode = editor_mode;
    clear_mode(MF_INSERT); /* type the text over the blank buffer */
    while (1) {
        key = next_key();
        if (key == 0) {
            break;
        }
        repl_process_key(key);
    }
    editor_mode = mode;
}

static const char *load_data;

static uint8_t next_data_key(void) {
    return (uint8_t)*(load_data++);
}

/* type a null-terminated string into the editor */
void repl_load_data(const char *data) {
    load_data = data;
    repl_load_stream(next_data_key);
}
