#include <atari7800.h>

#include "audio_driver.h"
#include "repl.h"
#include "tiamat.h"
#include "notes.h"
#include "playback_cursor.h"

#define STATUS_ROW 23

// define basic types for convenience
typedef unsigned char byte;	// 8-bit unsigned
typedef signed char sbyte;	// 8-bit signed
typedef unsigned short word;	// 16-bit signed

#define MSTAT_VBLANK	0x80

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


extern const uint8_t *example_library[];
extern uint8_t progRAM0[MAX_PROGRAM_SIZE];
extern uint8_t progRAM1[MAX_PROGRAM_SIZE];

extern uint8_t get_key();
uint8_t input_code;


void refresh_status_bar() {
    uint8_t col;
    // uint8_t row;
    uint8_t ch;
    uint8_t note;

    // col = 7;
    // row = STATUS_ROW;

    col = 11;
    status_row[col++] = playback_buffer == progRAM0 ? 'A' : 'B';
    status_row[col++] = test_mode(MF_UPDATE) ? 'U' : '.';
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

    // BUGBUG: checking run rate
    if (calls == 29) {
        status_row[REPL_BUFFER_COLS-1] = '=';
    } else if (calls > 29) {
        status_row[REPL_BUFFER_COLS-1] = '!';
    } else {
        status_row[REPL_BUFFER_COLS-1] = '<';
    }
    calls = 0;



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
                set_mode(MF_SWAP);
            }

        } else {
          input_code = get_key();
          if (input_code != 255) { // A or B 
            repl_process_key(input_code);
          }
        }

        if (test_mode(MF_PLAY)) {
            // run program
            if (update_channels() <= 0) {
                if (test_mode(MF_SWAP)) {
                    clear_mode(MF_SWAP);
                    swap_code_buffers();
                }
                reset_playback_state();
            }
        } else if (test_mode(MF_SWAP)) {
            clear_mode(MF_SWAP);
            swap_code_buffers();
            reset_playback_state();
        }

        refresh_source_display();
        // BUGBUG: LOOKS OKAY BUT WAY TOO SLOW
        refresh_playback_cursors();
        refresh_status_bar();
        
        if (test_mode(MF_PLAY)) {
            update_audio();
        } else {
            clear_audio();
        }

        // wait for vblank to end
        while ((MARIA.mstat & MSTAT_VBLANK) != 0) ;

        // wait for vblank to start
        while ((MARIA.mstat & MSTAT_VBLANK) == 0) ;

  	}

  }
