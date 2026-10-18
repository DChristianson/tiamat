


#include <assert.h>
#include <getopt.h>
#include "tiamat.h"
#include "notes.h"

#define MAX_OUT_BYTES 256

uint8_t randbyte(void) {
    return (uint8_t)(rand() & 0xff);
}

void test_run_cycles(const char * src, int sample_rate, const int *cycle_buffer, int cycles) {
    uint8_t out[MAX_OUT_BYTES];
    uint8_t backup[MAX_OUT_BYTES];
    memset(out, 0, sizeof(out));
    uint8_t src_index[SOURCE_INDEX_SIZE];
    memset(backup, 0, sizeof(backup));
    memset(src_index, 0, sizeof(src_index));
    init_context(src, out, backup, src_index, MAX_PROGRAM_SIZE, 0);
    reset_compiler_state();
    // compile
    while (compile_token() > 0) {
        // check for overflow into backup area
        for (size_t i = 0; i < sizeof(backup); i++) {
            if (backup[i] != 0) {
                printf("Backup[%zu] = %d at token %s, output_queue_length=%d\n", i, backup[i], token, output_queue_length);
            }
        }
    }
    assert(error_code == 0);
    // run cycles
    swap_code_buffers();
    reset_playback_state();

    printf("Running test '%s' for %d cycles at sample rate %d\n", src, cycles, sample_rate);
    uint16_t sample_period = BASE_CPS / sample_rate;
    uint16_t cycle_timer = 0;
    int cycle_count = 0;
    while (cycle_count < cycles) {
        // iterate playback engine
        if (update_channels() == 0) {
            reset_playback_state();
            continue;
        }
        if (cycle_timer-- > 0) {
            continue;
        }
        if (cycle_buffer[cycle_count] != channel_note[0]) {
            printf("%s Cycle %2d: Ch%d: expected %d, got %d\n", src, cycle_count, 0, cycle_buffer[cycle_count], channel_note[0]);
        }
        cycle_timer = sample_period;
        cycle_count++;
        // TODO: check other channels
    }
}

int main(int argc, char *argv[]) {
    // basic notes and cycles
    test_run_cycles("c4", 1, (const int[]){C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4}, 10);
    test_run_cycles("e4", 1, (const int[]){E_4, E_4, E_4, E_4, E_4, E_4, E_4, E_4, E_4, E_4}, 10);
    test_run_cycles("g4", 1, (const int[]){G_4, G_4, G_4, G_4, G_4, G_4, G_4, G_4, G_4, G_4}, 10);
    test_run_cycles("c4 e4 g4", 1, (const int[]){C_4, E_4, G_4, C_4, E_4, G_4, C_4, E_4, G_4}, 9);
    test_run_cycles("[c3 e3]", 2, (const int[]){C_3, E_3, C_3, E_3, C_3, E_3}, 6);
    test_run_cycles("[c4 e4 g4]", 3, (const int[]){C_4, E_4, G_4, C_4, E_4, G_4, C_4, E_4, G_4}, 9);
    test_run_cycles("<c4 e4 g4>", 1, (const int[]){C_4, E_4, G_4, C_4, E_4, G_4, C_4, E_4, G_4}, 9);
    test_run_cycles("[c4 <e4 g4>]", 2, (const int[]){C_4, E_4, C_4, G_4, C_4, E_4, C_4, G_4}, 8);
    test_run_cycles("[c4 e4 g4]*2", 6, (const int[]){C_4, E_4, C_4, G_4, C_4, E_4, C_4, G_4}, 8);
    test_run_cycles("<c4 e4 g4>*2", 1, (const int[]){C_4, E_4, C_4, G_4, C_4, E_4, C_4, G_4}, 8);
    test_run_cycles("<c4 <e4 g4>>", 1, (const int[]){C_4, E_4, C_4, G_4, C_4, E_4, C_4, G_4}, 8);
    
    // offsets
    test_run_cycles("0", 1, (const int[]){0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, 10);
    test_run_cycles("1 2 3 4 5 6 7 8", 1, (const int[]){C_4, D_4, E_4, F_4, G_4, A_4, B_4, C_4}, 8);

    // addition and subtraction
    test_run_cycles("c4+0", 1, (const int[]){C_4, C_4, C_4}, 3);
    test_run_cycles("c4-0", 1, (const int[]){C_4, C_4, C_4}, 3);
    test_run_cycles("c4+1", 1, (const int[]){D_4, D_4, D_4}, 3);
    test_run_cycles("c4-1", 1, (const int[]){B_3, B_3, B_3}, 3);

    // last note
    test_run_cycles("n", 1, (const int[]){C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4}, 10);
    test_run_cycles("n+2", 1, (const int[]){E_4, G_4, B_4, D_5, F_5, A_5, C_6, E_6, G_6, B_6}, 10);
    test_run_cycles("[n+1 n+2]", 2, (const int[]){D_4, F_4, G_4, B_4, C_5, E_5, F_5, B_5, C_5, E_5}, 10);
    test_run_cycles("[c4 n g4 n]", 4, (const int[]){C_4, C_4, G_4, G_4, C_4, C_4, G_4, G_4}, 8);
    test_run_cycles("[c4 n+1 n+2 n+3]", 1, (const int[]){C_4, Ds4, F_4, Gs4, C_4, Ds4, F_4, Gs4}, 8);

    // addition and subtraction with cycles and alternators
    test_run_cycles("c4+<0 1 2>", 1, (const int[]){C_4, D_4, E_4}, 3);
    test_run_cycles("[c3 a3]+1", 2, (const int[]){D_3, B_3, D_3, B_3, D_3, B_3}, 3);
    test_run_cycles("[c3 a3]+<0 1 2>", 2, (const int[]){C_3, B_3, E_3, A_3, D_3, C_4}, 3);
    test_run_cycles("<c4 d4 e4>+1", 1, (const int[]){D_4, E_4, F_4}, 3);
    test_run_cycles("<c4 d4 e4>+<0 1 2>", 1, (const int[]){C_4, E_4, G_4, C_4, E_4, G_4}, 6);

    // Randomization
    // c3?
    // ;
    // c3 d3? e3
    // ;
    // <? c3 d3 e3 >
    // ;
    // <? [c3 d3] e3 >
    // ;
    // <? [c3 d3] [e3 f3] >

    return 0;
}
