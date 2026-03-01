#include <stdio.h>
#include <stdint.h>
#include "repl.h"

uint8_t update = 0; // 0=edit; 1=update/compile;
uint8_t play = 0; // 0=pause; 1=play;

static void print_screen()
{
    for (int r = 0; r < REPL_DISPLAY_ROWS; ++r) {
        for (int c = 0; c < REPL_DISPLAY_COLS; ++c) {
            uint8_t ch = repl_get_char(r, c);
            if (ch == ' ') putchar('.');
            else if (ch >= 32 && ch < 127) putchar((char)ch);
            else putchar('?');
       }
       putchar('\n');
    }
}

void reset_compiler_state() {}
void refresh_source_display() {}

int main(void)
{
    repl_init();

    const char *s = "Hello, world!";
    for (const char *p = s; *p; ++p) repl_process_key((uint8_t)*p);

    printf("After typing:\n");
    print_screen();

    /* split after column 5 */
    repl_set_cursor(0, 5);
    repl_process_key(10); /* LF */

    printf("After linefeed at col 5:\n");
    print_screen();

    /* delete at start of row 1 */
    repl_set_cursor(1, 0);
    repl_process_key(127); /* DEL */
    printf("After delete at start of row1:\n");
    print_screen();

    /* test insert mode */
    repl_set_cursor(0, 0);
    editor_mode = 1; /* insert mode */
    repl_process_key((uint8_t)'X');
    printf("After insert 'X' at start of row0 (insert mode):\n");
    print_screen();

    for (int r = 0; r < REPL_DISPLAY_ROWS; ++r) {
        for (int c = 0; c < REPL_DISPLAY_COLS; ++c) {
            repl_process_key((uint8_t)'X');
       }
    }
    printf("Fill with X:\n");
    print_screen();

    repl_process_key(127);
    repl_process_key(127);
    printf("delete:\n");
    print_screen();

    repl_set_cursor(0, 0);
    for (int r = 0; r < REPL_DISPLAY_ROWS; ++r) {
        for (int c = 0; c < REPL_DISPLAY_COLS; ++c) {
            repl_process_key(127);
       }
    }
    printf("delete all:\n");
    print_screen();

    return 0;
}
