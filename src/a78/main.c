#include <atari7800.h>

#include "audio_driver.h"
#include "repl.h"
#include "tiamat.h"
#include "notes.h"

#define STATUS_ROW 23

// define basic types for convenience
typedef unsigned char byte;	// 8-bit unsigned
typedef signed char sbyte;	// 8-bit signed
typedef unsigned short word;	// 16-bit signed

#define MSTAT_VBLANK	0x80

// paddle readings (NMI counts, raw range ~0-42) are clamped to 0..PADDLE_MAX
#define PADDLE_MAX	31

// DLIs per frame; the NMI handler bumps `calls` once per DLI. repl_dll.s flags
// 29 zones, but they total 252 lines, past the end of the displayed lines, so
// the last zone's DLI never fires (measured 28 per frame in js7800).
#define DLIS_PER_FRAME	28
// most playback ticks to catch up in one pass after a slow iteration
#define MAX_CATCHUP_TICKS	4

extern uint8_t calls;
extern uint8_t status_row[REPL_BUFFER_COLS];
#pragma zpsym("calls")
extern void refresh_source_display();

static uint16_t rng_state = 0xace1u;

uint8_t randbyte(void) {
    uint8_t mix = (uint8_t)(calls ^ (uint8_t)rng_state);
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


extern const uint8_t *example_library[EXAMPLE_LIBRARY_SIZE];
extern uint8_t progRAM0[MAX_PROGRAM_SIZE];
extern uint8_t progRAM1[MAX_PROGRAM_SIZE];

extern uint8_t get_key();
uint8_t input_code;
static uint8_t paddle_phase = 0;
// DLIs counted over the last main loop pass, and DLIs not yet turned into ticks
static uint8_t loop_dlis = DLIS_PER_FRAME;
static uint8_t pending_dlis = DLIS_PER_FRAME;

static const uint8_t HEX[16] = {
    '0', '1', '2', '3', '4', '5', '6', '7',
    '8', '9', 'A', 'B', 'C', 'D', 'E', 'F'
};

void refresh_status_bar() {
    uint8_t col;
    // uint8_t row;
    uint8_t ch;
    uint8_t note;

    // col = 7;
    // row = STATUS_ROW;

    col = 11;
    status_row[col++] = playback_buffer == progRAM0 ? 'A' : 'B';
    status_row[col++] = test_mode(MF_UPDATE) ? 'U' : error_code ? 'E' : '.';
    if (test_mode(MF_PLAY)) {
        status_row[col++] = 'P';
    } else if (test_mode(MF_SWAP)) {
        status_row[col++] = 'S';
    } else {
        status_row[col++] = '.';
    }
    status_row[col++] = test_mode(MF_INSERT) ? 'I' : 'O';

    col = 17;
    for (ch = 0; ch < MAX_CHANNELS; ch++) {
        note = channel_note[ch];
        status_row[col++] = NOTES_0[note];
        status_row[col++] = NOTES_1[note];
        status_row[col++] = NOTES_2[note];
        col++;
    }

    // memory status
    status_row[col++] = 'M'; // mark status with 'M'
    status_row[col++] = output_queue_length == 0 ? '.' : '+';
    status_row[col++] = output_queue_length > 0x0f ? '+' : '.';
    status_row[col++] = output_queue_length > 0xff ? '+' : '.';

    // paddles
    status_row[30] = HEX[global_inputs[0] >> 4];
    status_row[31] = HEX[global_inputs[0] & 0x0f];
    status_row[33] = HEX[global_inputs[1] >> 4];
    status_row[34] = HEX[global_inputs[1] & 0x0f];


    // run rate ('!' = last pass took more than one frame)
    if (loop_dlis == DLIS_PER_FRAME) {
        status_row[REPL_BUFFER_COLS-1] = '=';
    } else if (loop_dlis > DLIS_PER_FRAME) {
        status_row[REPL_BUFFER_COLS-1] = '!';
    } else {
        status_row[REPL_BUFFER_COLS-1] = '<';
    }



    // // vram_write_char_at(col++, row, ' ');
    // // vram_write_char_at(col++, row, test_mode(MF_UPDATE) ? 'U' : '.');
    // // vram_write_char_at(col++, row, test_mode(MF_SWAP) ? 'S' : '.');
    // // vram_write_char_at(col++, row, test_mode(MF_PLAY) ? '>' : '.');
    // // vram_write_char_at(col++, row, test_mode(MF_INSERT) ? 'I' : '.');
    // // vram_write_char_at(col++, row, ' ');
    // // vram_write_char_at(col++, row, 'M');
    // // vram_write_uint16(col++, row, output_queue_length);
    // // col += 4;
    // // vram_write_char_at(col++, row, ' ');
    // // if (error_code > 0) {
    // //     vram_write_char_at(col++, row, 'E');
    // //     vram_write_uint8(col, row, error_code);
    // //     col += 3;
    // // } else {
    // //     vram_write_str_at(col, row, "    ");
    // //     col += 4;
    // // }
    // // BUGBUG: checking run rate
    // if (calls == 29) {
    //     vram_write_char_at(20, row, '=');
    // } else if (calls > 29) {
    //     vram_write_char_at(20, row, '!');
    // } else {
    //     vram_write_char_at(20, row, '<');
    // }
    // calls = 0;
    // // vram_write_uint8(col, row, calls);
    // // col += 3;
    // // calls = 0;
    // // while (col < REPL_BUFFER_COLS) {
    // //     vram_write_char_at(col++, row, ' ');
    // // }

}


void main()
{
    repl_init();
    init_context(repl_storage, progRAM0, progRAM1, repl_index, MAX_PROGRAM_SIZE, REPL_BUFFER_COLS);
    reset_compiler_state();
    reset_playback_state();
    //init_status_bar();

    repl_load_data(example_library[0]);

    // run
  	while (1) {
        
        if (test_mode(MF_UPDATE)) {
            // load program
            int state = compile_token();
            if (state <= 0) {
                clear_mode(MF_UPDATE);
                if (state == 0) {
                    set_mode(MF_SWAP);
                } // else it failed, keep the last program
            }

        } else {
          input_code = get_key();
          if (input_code != 255) { // A or B 
            repl_process_key(input_code);
          }
        }

        if (test_mode(MF_PLAY)) {
            // run program: one playback tick per elapsed frame, so a pass
            // that overruns a frame doesn't stretch the music
            uint8_t ticks = 0;
            while (pending_dlis >= DLIS_PER_FRAME) {
                pending_dlis -= DLIS_PER_FRAME;
                ticks++;
            }
            if (ticks > MAX_CATCHUP_TICKS) {
                ticks = MAX_CATCHUP_TICKS;
            }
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
            }
        } else if (test_mode(MF_SWAP)) {
            clear_mode(MF_SWAP);
            swap_code_buffers();
            reset_playback_state();
        }

        // set up the TIA before the display work, so a pass that runs long
        // doesn't delay the new note into the next frame
        if (test_mode(MF_PLAY)) {
            update_controls();
            update_audio();
        } else {
            clear_audio();
        }

        refresh_source_display();
        refresh_status_bar();

        // wait for vblank to end
        while ((MARIA.mstat & MSTAT_VBLANK) != 0) ;

        // wait for vblank to start
        while ((MARIA.mstat & MSTAT_VBLANK) == 0) ;

        // No NMIs fire in vblank, so `calls` is stable here: a whole number
        // of frames' worth of DLIs since the last pass.
        loop_dlis = calls;
        calls = 0;
        pending_dlis += loop_dlis;
        if (!test_mode(MF_PLAY)) {
            pending_dlis = DLIS_PER_FRAME;
        }

        // Paddles take up to ~380 scanlines to charge, more than one frame, so
        // read them every other pass: take the latched values, then dump the
        // caps. The NMI handler releases the dump on the first DLI of the next
        // frame and counts NMIs until each paddle charges. No NMIs fire in
        // vblank, so the latches are stable here.
        if (paddle_phase ^= 1) {
            global_inputs[0] = input0_latch > PADDLE_MAX ? PADDLE_MAX : input0_latch;
            global_inputs[1] = input1_latch > PADDLE_MAX ? PADDLE_MAX : input1_latch;
            TIA.vblank = 0x80;
            paddle_dump = 1;
        }

  	}

  }
