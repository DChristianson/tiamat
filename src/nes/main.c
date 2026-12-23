/* Enkidu: the TIAMAT editor on NES/Famicom hardware, playing on the APU (audio_driver.s).
   Typing is on the Family BASIC keyboard (keyboard.c). The joypad:

     D-pad   the paddles without a Vaus: left/right move p0, up/down move p1 (0..PADDLE_MAX)
     A       Esc U: compile the buffer (it plays once it compiles, if playing)
     B       Esc P: play/pause
     Select  Esc L: load the next example program

   The paddles: an Arkanoid Vaus on NES port 1 sets p0 and one on port 2 sets p1; the d-pad
   steers a paddle whose port has none, so a joypad on port 1 and a Vaus on port 2 work too.
   The Vaus fire button is ignored.
*/
#include "repl.h"
#include "tiamat.h"
#include "notes.h"
#include "screen.h"
#include "audio_driver.h"
#include "input.h"

#if REPL_VIEWPORT_ROWS != REPL_BUFFER_ROWS
#error "the Enkidu screen shows the whole buffer: no viewport scrolling yet"
#endif
#if REPL_BUFFER_COLS != SCREEN_COLS
#error "the Enkidu screen is 32 columns wide"
#endif

// most playback ticks to catch up in one pass after a slow iteration
#define MAX_CATCHUP_TICKS   4

// the d-pad paddles: the 7800's range. A tap moves one step; held, it moves on after
// PADDLE_DELAY frames, then a step every PADDLE_FRAMES (about 1.2 s end to end)
#define PADDLE_MAX          31
#define PADDLE_DELAY        12
#define PADDLE_FRAMES       2

#define NO_KEY              255

#define NT0                 0x2000
#define CURSOR_TILE         0x80    // solid block (see scripts/a78_font_to_chr.py)
#define SPRITE_BEHIND       0x20    // the text shows through the block
#define SPRITE_HIDDEN       0xFF

/* Working state lives in the console's 2 KB; the cart's battery-backed PRG-RAM (the CART
   segment, see mmc3.cfg) holds what may persist: the editor buffer, and the two compiled
   program buffers, which are only a cache (every compile rewrites them) but don't fit in 2 KB.
   crt0 doesn't clear CART. */
#pragma bss-name (push, "CART")
uint8_t repl_storage[REPL_BUFFER_SIZE + 1];
uint8_t progRAM0[MAX_PROGRAM_SIZE];
uint8_t progRAM1[MAX_PROGRAM_SIZE];
#pragma bss-name (pop)
uint8_t repl_index[SOURCE_INDEX_SIZE];

/* the example library, in PRG bank 0 (example_library.c): only bank_peek can read it */
extern const char * const example_library[EXAMPLE_LIBRARY_SIZE];
static const char *example_char;

uint8_t repl_example_open(uint8_t index) {
    const uint8_t *entry = (const uint8_t *)&example_library[index];
    example_char = (const char *)(bank_peek(entry) | (bank_peek(entry + 1) << 8));
    return example_char != NULL;
}

uint8_t repl_example_next(void) {
    return bank_peek(example_char++);
}

/* the status bar is written straight into the NMI's row buffer, slots 2 and 3 */
#define status_rows ((uint8_t (*)[SCREEN_COLS])(vram_buf + 2 * VRAM_SLOT_COLS))

static uint8_t last_nmi;
// frames counted over the last main loop pass, and playback ticks not yet run
static uint8_t loop_frames = 1;
static uint8_t pending_ticks = 1;
// TIAMAT plays 60 ticks a second: one a frame at 60 Hz, 6 every 5 frames at 50 Hz.
// tick_phase counts fifths of a tick.
static uint8_t region;
static uint8_t ticks_per_frame = 5;
static uint8_t tick_phase;

static const char REGION_NAME[3] = { 'N', 'P', 'D' };
// next row to redraw when no row is marked as changed
static uint8_t refresh_row;

static uint8_t key_queue[8];
static uint8_t key_head;
static uint8_t key_tail;
static uint8_t last_pad;
static uint8_t paddle_timer;
static uint8_t next_example = 1;

static uint16_t rng_state = 0xace1u;

uint8_t randbyte(void) {
    uint8_t mix = (uint8_t)(nmi_count ^ (uint8_t)rng_state);
    rng_state ^= (uint16_t)mix;
    if (rng_state == 0) {
        rng_state = 0x1d3fu;
    }

    /* 16-bit Galois LFSR with maximal-length polynomial. */
    if (rng_state & 1u) {
        rng_state = (rng_state >> 1) ^ 0xb400u;
    } else {
        rng_state >>= 1;
    }

    return (uint8_t)(rng_state & 0x00ffu);
}

/* ------------------------------------------------------------------ input */

void push_key(uint8_t key) {
    uint8_t next = (key_tail + 1) & (sizeof(key_queue) - 1);
    if (next != key_head) {   // full: drop it
        key_queue[key_tail] = key;
        key_tail = next;
    }
}

static uint8_t pop_key(void) {
    uint8_t key;
    if (key_head == key_tail) {
        return NO_KEY;
    }
    key = key_queue[key_head];
    key_head = (key_head + 1) & (sizeof(key_queue) - 1);
    return key;
}

void push_command(uint8_t command) {
    push_key(KEY_ESCAPE);
    push_key(command);
}

static void step_paddles(uint8_t pad) {
    if ((pad & PAD_RIGHT) && global_inputs[0] < PADDLE_MAX) global_inputs[0]++;
    if ((pad & PAD_LEFT) && global_inputs[0] > 0)           global_inputs[0]--;
    if ((pad & PAD_UP) && global_inputs[1] < PADDLE_MAX)    global_inputs[1]++;
    if ((pad & PAD_DOWN) && global_inputs[1] > 0)           global_inputs[1]--;
}

static void poll_controllers(void) {
    uint8_t pad = read_controllers();
    uint8_t pressed = pad & ~last_pad;
    uint8_t vaus_dpad;
    last_pad = pad;

    if (pressed & PAD_A) {
        push_command('u');
    }
    if (pressed & PAD_B) {
        push_command('p');
    }
    if (pressed & PAD_SELECT) {
        push_command('l');
        push_key('0' + next_example);
        if (++next_example >= EXAMPLE_LIBRARY_SIZE) {
            next_example = 0;
        }
    }

    // a Vaus takes its paddle from the d-pad
    vaus_dpad = read_vaus();
    pad &= ~vaus_dpad;
    pressed &= ~vaus_dpad;
    if (pressed & 0x0f) {
        step_paddles(pressed); // a tap moves one step
        paddle_timer = PADDLE_DELAY;
    } else if (pad & 0x0f) {
        if (--paddle_timer == 0) {
            step_paddles(pad);
            paddle_timer = PADDLE_FRAMES;
        }
    }
}

/* ------------------------------------------------------------------ status bar */

static const uint8_t HEX[16] = {
    '0', '1', '2', '3', '4', '5', '6', '7',
    '8', '9', 'A', 'B', 'C', 'D', 'E', 'F'
};

// one status row of text, padded with spaces
static void status_text(uint8_t row, const char *text) {
    uint8_t col = 0;
    while (col < SCREEN_COLS && text[col]) {
        status_rows[row][col] = text[col];
        col++;
    }
    while (col < SCREEN_COLS) {
        status_rows[row][col++] = ' ';
    }
}

static void status_page(const char *row0, const char *row1) {
    status_text(0, row0);
    status_text(1, row1);
}

/* row 0: name, buffer, mode flags, memory, paddles, run rate; row 1: each channel's note */
static void live_status(void) {
    uint8_t *row = status_rows[0];
    uint8_t col;
    uint8_t ch;
    uint8_t note;

    status_text(0, "ENKIDU");
    col = 7;
    row[col++] = playback_buffer == progRAM0 ? 'A' : 'B';
    row[col++] = test_mode(MF_UPDATE) ? 'U' : error_code ? 'E' : '.';
    if (test_mode(MF_PLAY)) {
        row[col++] = 'P';
    } else if (test_mode(MF_SWAP)) {
        row[col++] = 'S';
    } else {
        row[col++] = '.';
    }
    row[col++] = test_mode(MF_INSERT) ? 'I' : 'O';

    // memory status
    col = 12;
    row[col++] = 'M';
    row[col++] = output_queue_length == 0 ? '.' : '+';
    row[col++] = output_queue_length > 0x0f ? '+' : '.';
    row[col++] = output_queue_length > 0xff ? '+' : '.';

    // paddles
    col = 17;
    row[col++] = HEX[global_inputs[0] >> 4];
    row[col++] = HEX[global_inputs[0] & 0x0f];
    col++;
    row[col++] = HEX[global_inputs[1] >> 4];
    row[col++] = HEX[global_inputs[1] & 0x0f];

    // region (NTSC, PAL, Dendy) and run rate ('!' = last pass took more than one frame)
    row[SCREEN_COLS - 3] = REGION_NAME[region];
    row[SCREEN_COLS - 1] = loop_frames > 1 ? '!' : '=';

    // keyboard: F (Family BASIC) or S (Subor), ? while it isn't known, . if none answers
    if (!keyboard_present) {
        row[23] = '.';
    } else if (kbd_layout == KBD_LAYOUT_FAMILY || kbd_layout == KBD_LAYOUT_SUBOR) {
        row[23] = kbd_layout;
    } else {
        row[23] = '?';
        status_text(1, "Keyboard? Press RETURN");
        return;
    }

    status_text(1, "");
    row = status_rows[1];
    col = 0;
    for (ch = 0; ch < MAX_CHANNELS; ch++) {
        note = channel_note[ch];
        row[col++] = NOTES_0[note];
        row[col++] = NOTES_1[note];
        row[col++] = NOTES_2[note];
        col++;
    }
}

void refresh_status_bar(void) {
    if (test_mode(MF_ESCAPE)) {
        if (editor_command == 'd') {
            status_page("Delete line?", "Press D to confirm");
        } else if (editor_command == 'c') {
            status_page("Clear everything?", "Press C to confirm");
        } else {
            status_page("(U)pdate (P)lay/pause (I)ns/Over",
                        "(D)el (C)lear (L)oad (R)efresh");
        }
    } else if (test_mode(MF_LOAD)) {
        status_page("Load example:", "press 0-9");
    } else {
        live_status();
    }
}

/* ------------------------------------------------------------------ screen */

/* repl.c calls this to redraw everything */
void refresh_source_display(void) {
    memset(row_status, 1, REPL_BUFFER_ROWS);
}

static void stage_slot(uint8_t slot, uint8_t screen_row, const uint8_t *text) {
    uint16_t addr = NT0 + (uint16_t)screen_row * SCREEN_COLS;
    vram_addr_hi[slot] = (uint8_t)(addr >> 8);
    vram_addr_lo[slot] = (uint8_t)addr;
    memcpy(vram_buf + slot * VRAM_SLOT_COLS, text, VRAM_SLOT_COLS);
}

/* Give the NMI two editor rows (changed rows first, otherwise the next row in turn, so
   anything written to the buffer behind the editor's back shows up within 12 frames) and
   the status bar. */
static void stage_screen(void) {
    uint8_t slot;
    uint8_t row;
    uint8_t i;

    if (vram_ready) {
        return; // the NMI hasn't taken the last batch yet
    }
    for (slot = 0; slot < 2; slot++) {
        row = NO_KEY;
        for (i = 0; i < REPL_BUFFER_ROWS; i++) {
            if (row_status[i]) {
                row = i;
                break;
            }
        }
        if (row == NO_KEY) {
            row = refresh_row;
            if (++refresh_row >= REPL_BUFFER_ROWS) {
                refresh_row = 0;
            }
        }
        row_status[row] = 0;
        stage_slot(slot, SCREEN_TEXT_ROW + row, repl_storage + row * REPL_BUFFER_COLS);
    }
    // the status rows are already in slots 2 and 3: just their addresses
    vram_addr_hi[2] = (uint8_t)((NT0 + SCREEN_STATUS_ROW * SCREEN_COLS) >> 8);
    vram_addr_lo[2] = (uint8_t)(NT0 + SCREEN_STATUS_ROW * SCREEN_COLS);
    vram_addr_hi[3] = (uint8_t)((NT0 + (SCREEN_STATUS_ROW + 1) * SCREEN_COLS) >> 8);
    vram_addr_lo[3] = (uint8_t)(NT0 + (SCREEN_STATUS_ROW + 1) * SCREEN_COLS);
    vram_ready = 1;
}

static void place_cursor(uint8_t sprite, const Cursor *cursor, uint8_t palette) {
    uint8_t *s = oam + (sprite << 2);
    if (cursor->row < 0 || cursor->row >= REPL_BUFFER_ROWS ||
        cursor->col < 0 || cursor->col >= REPL_BUFFER_COLS) {
        s[0] = SPRITE_HIDDEN;
        return;
    }
    s[0] = (uint8_t)((SCREEN_TEXT_ROW + cursor->row) * 8 - 1); // sprites show a line late
    s[1] = CURSOR_TILE;
    s[2] = SPRITE_BEHIND | palette;
    s[3] = (uint8_t)(cursor->col * 8);
}

/* sprite 0 is the editor cursor (palette 0), in front; then one playback cursor per channel */
static void place_cursors(void) {
    uint8_t ch;
    place_cursor(0, &repl_cursor, 0);
    for (ch = 0; ch < MAX_CHANNELS; ch++) {
        if (test_mode(MF_PLAY)) {
            place_cursor(ch + 1, &channel_playback_cursor[ch], 1 + ch % 3);
        } else {
            oam[(ch + 1) << 2] = SPRITE_HIDDEN;
        }
    }
}

/* ------------------------------------------------------------------ audio */

static void init_audio(void) {
    region = detect_region();
    if (region != REGION_NTSC) {
        ticks_per_frame = 6;
    }
    audio_init(region);
}

/* ------------------------------------------------------------------ main loop */

/* The editor buffer is in the battery RAM. It still holds a program if every cell is printable
   and the 0 that ends the source is there: then power-on keeps it. A new cartridge's RAM (zeros
   in the emulator, noise on hardware) fails, and gets example 0. */
static uint8_t buffer_kept(void) {
    uint16_t i;
    uint8_t c;
    if (repl_storage[REPL_BUFFER_SIZE] != 0) return 0;
    for (i = 0; i < REPL_BUFFER_SIZE; ++i) {
        c = repl_storage[i];
        if (c < ' ' || c > '~') return 0;
    }
    return 1;
}

void main(void)
{
    uint8_t key;
    uint8_t ticks;
    uint8_t kept;

    init_audio(); // first: it times a frame, so nothing else may be going on
    kept = buffer_kept();
    if (kept) {
        repl_reset();
    } else {
        repl_init();
    }
    init_context(repl_storage, progRAM0, progRAM1, repl_index, MAX_PROGRAM_SIZE, REPL_BUFFER_COLS);
    reset_compiler_state();
    reset_playback_state();

    if (!kept) {
        repl_example_open(0);
        repl_load_stream(repl_example_next);
    }
    last_nmi = nmi_count;

    while (1) {

        if (test_mode(MF_UPDATE)) {
            // compile one token per pass
            int8_t state = compile_token();
            if (state <= 0) {
                clear_mode(MF_UPDATE);
                if (state == 0) {
                    set_mode(MF_SWAP);
                } // else it failed, keep the last program
            }
        } else {
            key = pop_key();
            if (key != NO_KEY) {
                repl_process_key(key);
            }
        }

        if (test_mode(MF_PLAY)) {
            // one playback tick per elapsed frame, so a pass that overruns a frame
            // doesn't stretch the music
            ticks = pending_ticks > MAX_CATCHUP_TICKS ? MAX_CATCHUP_TICKS : pending_ticks;
            pending_ticks = 0;
            while (ticks--) {
                if (update_channels() <= 0) {
                    if (test_mode(MF_SWAP)) {
                        clear_mode(MF_SWAP);
                        swap_code_buffers();
                    }
                    reset_playback_state();
                    // start the next pass on this same tick, so the loop
                    // point doesn't add a silent frame
                    update_channels();
                }
                // per tick, not per frame: envelope times stay the same at 50 Hz
                envelope_tick();
            }
            update_controls();
            update_audio();
        } else {
            if (test_mode(MF_SWAP)) {
                clear_mode(MF_SWAP);
                swap_code_buffers();
                reset_playback_state();
            }
            clear_audio();
        }

        refresh_status_bar();
        stage_screen();
        place_cursors();

        // wait for the next vblank
        while (nmi_count == last_nmi) ;
        loop_frames = nmi_count - last_nmi;
        last_nmi += loop_frames;
        for (ticks = loop_frames; ticks; ticks--) {
            tick_phase += ticks_per_frame;
            while (tick_phase >= 5) {
                tick_phase -= 5;
                pending_ticks++;
            }
        }
        if (!test_mode(MF_PLAY)) {
            pending_ticks = 1;
            tick_phase = 0;
        }

        poll_keyboard();
        poll_controllers();
    }
}
