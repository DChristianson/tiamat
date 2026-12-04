
#include "repl.h"

static void print_screen(void)
{
    for (int16_t r = 0; r < REPL_BUFFER_ROWS; ++r) {
        for (int16_t c = 0; c < REPL_BUFFER_COLS; ++c) {
            uint8_t ch = repl_get_char(r, c);
            if (ch == ' ') putchar('.');
            else if (ch >= 32 && ch < 127) putchar((char)ch);
            else putchar('?');
       }
       putchar('\n');
    }
    printf("cursor: %d,%d mode: 0x%02x\n", repl_cursor.row, repl_cursor.col, editor_mode);
}

const char *example_library[EXAMPLE_LIBRARY_SIZE] = {0};

void reset_compiler_state(void) {}
void refresh_source_display(void) {}

int main(void)
{
    repl_init();
    editor_mode = 0; /* overwrite mode; insert is tested below */

    const char *s = "Hello, world!";
    for (const char *p = s; *p; ++p) repl_process_key((uint8_t)*p);

    printf("After typing:\n");
    print_screen();

    /* split after column 5 */
    repl_set_cursor(0, 5);
    repl_process_key(KEY_RETURN); /* CR */

    printf("After carriage return at col 5:\n");
    print_screen();

    /* delete at start of row 1 */
    repl_set_cursor(1, 0);
    repl_process_key(KEY_DELETE); /* DEL */
    printf("After delete at start of row1:\n");
    print_screen();

    /* test insert mode */
    repl_set_cursor(0, 0);
    editor_mode = 1; /* insert mode */
    repl_process_key((uint8_t)'X');
    printf("After insert 'X' at start of row0 (insert mode):\n");
    print_screen();

    for (int r = 0; r < REPL_BUFFER_ROWS; ++r) {
        for (int c = 0; c < REPL_BUFFER_COLS; ++c) {
            repl_process_key((uint8_t)'X');
       }
    }
    printf("Fill with X:\n");
    print_screen();

    repl_process_key(KEY_DELETE);
    repl_process_key(KEY_DELETE);
    printf("delete last char:\n");
    print_screen();

    repl_set_cursor(0, 0);
    repl_process_key(KEY_DELETE);
    repl_process_key(KEY_DELETE);
    printf("delete first two char:\n");
    print_screen();

    /* delete line is escape, 'd', then a second 'd' to confirm */
    repl_set_cursor(0, 0);
    repl_process_key(KEY_ESCAPE);
    repl_process_key('d');
    repl_process_key('d');
    printf("delete one line:\n");
    print_screen();

    repl_set_cursor(0, 0);
    for (int r = 0; r < REPL_BUFFER_ROWS; ++r) {
        repl_process_key(KEY_ESCAPE);
        repl_process_key('d');
        repl_process_key('d');
    }
    printf("delete all lines line:\n");
    print_screen();

    /* clear is escape, 'c', then a second 'c' to confirm; any other key cancels */
    s = "abc";
    for (const char *p = s; *p; ++p) repl_process_key((uint8_t)*p);
    repl_process_key(KEY_ESCAPE);
    repl_process_key('c');
    repl_process_key('x');
    printf("clear cancelled:\n");
    print_screen();

    repl_process_key(KEY_ESCAPE);
    repl_process_key('c');
    repl_process_key('c');
    printf("clear confirmed:\n");
    print_screen();

    /* delete works in either case, any other key cancels, and it redraws every row it changes */
    s = "one\x0dtwo\x0dthree";
    for (const char *p = s; *p; ++p) repl_process_key(*p == '\x0d' ? KEY_RETURN : (uint8_t)*p);
    repl_set_cursor(1, 0);
    repl_process_key(KEY_ESCAPE);
    repl_process_key('d');
    repl_process_key('x');
    printf("delete cancelled:\n");
    print_screen();

    memset(row_status, 0, sizeof(row_status));
    repl_process_key(KEY_ESCAPE);
    repl_process_key('D');
    repl_process_key('D');
    printf("delete one line in upper case:\n");
    print_screen();
    printf("redraw rows:");
    for (int r = 0; r < REPL_BUFFER_ROWS; ++r) {
        if (row_status[r]) printf(" %d", r);
    }
    printf("\n");


    return 0;
}
