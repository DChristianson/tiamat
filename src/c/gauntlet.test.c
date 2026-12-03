


#include <assert.h>
#include <getopt.h>
#include "tiamat.h"
#include "notes.h"

#define MAX_OUT_BYTES 256

static int failures = 0;

uint8_t randbyte(void) {
    return (uint8_t)(rand() & 0xff);
}

/* compile src, returns the compiler error code */
static uint8_t compile_source(const char *src, uint8_t *out, uint8_t *backup, uint8_t *src_index) {
    memset(out, 0, MAX_OUT_BYTES);
    memset(backup, 0, MAX_OUT_BYTES);
    memset(src_index, 0, SOURCE_INDEX_SIZE);
    init_context((const uint8_t *)src, out, backup, src_index, MAX_OUT_BYTES, 64);
    reset_compiler_state();
    while (compile_token() > 0) {
        // check for overflow into backup area
        for (size_t i = 0; i < MAX_OUT_BYTES; i++) {
            if (backup[i] != 0) {
                printf("Backup[%zu] = %d at token %s, output_queue_length=%d\n", i, backup[i], token, output_queue_length);
            }
        }
    }
    return error_code;
}

/* src is not supported by the compiler yet, so it must fail to compile */
void test_compile_error(const char *src) {
    uint8_t out[MAX_OUT_BYTES];
    uint8_t backup[MAX_OUT_BYTES];
    uint8_t src_index[SOURCE_INDEX_SIZE];
    printf("Running test '%s' for a compile error\n", src);
    if (compile_source(src, out, backup, src_index) == 0) {
        printf("%s: expected a compile error\n", src);
        failures++;
    }
}

void test_run_cycles(const char * src, int sample_rate, const int *cycle_buffer, int cycles) {
    uint8_t out[MAX_OUT_BYTES];
    uint8_t backup[MAX_OUT_BYTES];
    uint8_t src_index[SOURCE_INDEX_SIZE];
    if (compile_source(src, out, backup, src_index) != 0) {
        printf("%s: compile error %d\n", src, error_code);
        failures++;
        return;
    }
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
            failures++;
        }
        cycle_timer = sample_period;
        cycle_count++;
        // TODO: check other channels
    }
}

/* a failed compile must not disturb the program that is playing */
void test_failed_compile(const char *src, const char *bad_src, const int *notes, int count) {
    uint8_t out[MAX_OUT_BYTES];
    uint8_t backup[MAX_OUT_BYTES];
    uint8_t src_index[SOURCE_INDEX_SIZE];
    printf("Running test '%s' then failing to compile '%s'\n", src, bad_src);
    if (compile_source(src, out, backup, src_index) != 0) {
        printf("%s: compile error %d\n", src, error_code);
        failures++;
        return;
    }
    swap_code_buffers();
    reset_playback_state();
    update_channels();
    token_src = (const uint8_t *)bad_src;
    reset_compiler_state();
    while (compile_token() > 0) {}
    if (error_code == 0) {
        printf("%s: expected a compile error\n", bad_src);
        failures++;
    }
    swap_code_buffers();
    for (int i = 0; i < count; i++) {
        // both channels, one pass per step
        reset_playback_state();
        update_channels();
        if (channel_note[0] != notes[0] || channel_note[1] != notes[1]) {
            printf("%s: pass %d plays %d %d\n", src, i, channel_note[0], channel_note[1]);
            failures++;
        }
        while (update_channels() > 0) {}
    }
}

int main(int argc, char *argv[]) {
    test_failed_compile("ch0: c4 ch1: e4", "[<bend=0 bend=-5 bend=5> c4]*4", (const int[]){C_4, E_4}, 3);
    test_failed_compile("c4", "[c4 d4", (const int[]){C_4, 0}, 3);
    test_failed_compile("c4", "ch1: c4 c4 c4 [bend=-5]", (const int[]){C_4, 0}, 3);

    // basic notes and cycles
    test_run_cycles("c4", 1, (const int[]){C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4}, 10);
    test_run_cycles("e4", 1, (const int[]){E_4, E_4, E_4, E_4, E_4, E_4, E_4, E_4, E_4, E_4}, 10);
    test_run_cycles("g4", 1, (const int[]){G_4, G_4, G_4, G_4, G_4, G_4, G_4, G_4, G_4, G_4}, 10);
    test_run_cycles("c4 e4 g4", 1, (const int[]){C_4, E_4, G_4, C_4, E_4, G_4, C_4, E_4, G_4}, 9);
    test_run_cycles("[c3 e3]", 2, (const int[]){C_3, E_3, C_3, E_3, C_3, E_3}, 6);
    test_run_cycles("[c4 e4 g4]", 3, (const int[]){C_4, E_4, G_4, C_4, E_4, G_4, C_4, E_4, G_4}, 9);
    test_run_cycles("<c4 e4 g4>", 1, (const int[]){C_4, E_4, G_4, C_4, E_4, G_4, C_4, E_4, G_4}, 9);
    test_run_cycles("[c4 <e4 g4>]", 2, (const int[]){C_4, E_4, C_4, G_4, C_4, E_4, C_4, G_4}, 8);
    test_run_cycles("[c4 e4 g4]*2", 6, (const int[]){C_4, E_4, G_4, C_4, E_4, G_4, C_4, E_4}, 8);
    // two alternator steps per cycle, so sampling once per cycle sees every other step
    test_run_cycles("<c4 e4 g4>*2", 1, (const int[]){C_4, G_4, E_4, C_4, G_4, E_4, C_4, G_4}, 8);
    test_run_cycles("<c4 <e4 g4>>", 1, (const int[]){C_4, E_4, C_4, G_4, C_4, E_4, C_4, G_4}, 8);
    
    // offsets: scale degrees from c4, mod 7 by default
    test_run_cycles("0", 1, (const int[]){C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4}, 10);
    test_run_cycles("1 2 3 4 5 6 7 8", 1, (const int[]){D_4, E_4, F_4, G_4, A_4, B_4, C_4, D_4}, 8);

    // addition and subtraction
    test_run_cycles("c4+0", 1, (const int[]){C_4, C_4, C_4}, 3);
    test_run_cycles("c4-0", 1, (const int[]){C_4, C_4, C_4}, 3);
    test_run_cycles("c4+1", 1, (const int[]){D_4, D_4, D_4}, 3);
    test_run_cycles("c4-1", 1, (const int[]){B_3, B_3, B_3}, 3);

    // last note
    test_run_cycles("n", 1, (const int[]){C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4, C_4}, 10);
    test_run_cycles("n+2", 1, (const int[]){E_4, G_4, B_4, D_5, F_5, A_5, C_6, E_6, G_6, B_6}, 10);
    test_run_cycles("[n+1 n+2]", 2, (const int[]){D_4, F_4, G_4, B_4, C_5, E_5, F_5, A_5, B_5, D_6}, 10);
    test_run_cycles("[c4 n g4 n]", 4, (const int[]){C_4, C_4, G_4, G_4, C_4, C_4, G_4, G_4}, 8);
    test_run_cycles("[c4 n+1 n+2 n+3]", 4, (const int[]){C_4, D_4, F_4, B_4, C_4, D_4, F_4, B_4}, 8);

    // addition and subtraction with cycles and alternators is not supported yet,
    // see test_01_alternator.tmt "alternator math"
    test_compile_error("c4+<0 1 2>");
    test_compile_error("[c3 a3]+1");
    test_compile_error("[c3 a3]+<0 1 2>");
    test_compile_error("<c4 d4 e4>+1");
    test_compile_error("<c4 d4 e4>+<0 1 2>");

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

    printf("gauntlet.test: %s (%d failures)\n", failures ? "FAIL" : "PASS", failures);
    return failures ? 1 : 0;
}
