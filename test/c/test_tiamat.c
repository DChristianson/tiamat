#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>
#include <getopt.h>
#include "tiamat.h"

static const int MAX_OUT_BYTES = 256;
static const int CYCLES_PER_SECOND = 60;
static const int DEFAULT_PLAYBACK_CYCLES = CYCLES_PER_SECOND * 10; // 10 seconds at 60Hz

uint8_t *read_source_file(const char *filename, size_t *out_len) {
    FILE *f = fopen(filename, "rb");
    if (!f) return NULL;
    fseek(f, 0, SEEK_END);
    long fsize = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (fsize <= 0) {
        fclose(f);
        return NULL;
    }
    uint8_t *buf = (uint8_t *)malloc(fsize + 1);
    if (!buf) {
        fclose(f);
        return NULL;
    }
    size_t read_bytes = fread(buf, 1, fsize, f);
    fclose(f);
    if (read_bytes != (size_t)fsize) {
        free(buf);
        return NULL;
    }
    buf[fsize-1] = '\0'; // ensure null termination, overwrite eof
    if (out_len) *out_len = (size_t)fsize;
    return buf;
}

const char* _NOTES[] = {
    "c", "cs", "d", "ds", "e", "f", "fs", "g", "gs", "a", "as", "b"
};

static struct option longopts[] = { {"playback-cycles", required_argument, NULL, 'n'}, {0} };

int main(int argc, char *argv[]) {
    // parse command line
    int playback_cycles = DEFAULT_PLAYBACK_CYCLES;
    int c;
    while ((c = getopt_long(argc, argv, "n:", longopts, NULL)) != -1) {
        if (c == 'n') playback_cycles = atoi(optarg);
    }
    if (optind >= argc) { fprintf(stderr, "Compile and test tiamat source.\nUsage: %s [-n|--playback-cycles N] filename\n", argv[0]); return 1; }
    const char *filename = argv[optind];

    // read soruce file
    size_t src_len;
    uint8_t *src = read_source_file(filename, &src_len);
    if (!src) {
        fprintf(stderr, "Error: could not read file %s\n", filename);
        return 1;
    }

    uint8_t out[MAX_OUT_BYTES];
    init_context(src, out, out, MAX_PROGRAM_SIZE, 0);
    reset_compiler_state();
    

    // compile
    while (compile_token() > 0);
    free(src);
    if (error_code != 0) {
        fprintf(stderr, "Error: %s\n", error);
        return 1;
    }

    printf("Compiled output (%d bytes):\n", output_queue_length);
    for (size_t i = 0; i < output_queue_length;) {
        uint8_t c = output_queue[i++];
        if (c & 0x80) {
            if (c == 0x80) {
                int8_t speed = output_queue[i++];
                int8_t count = output_queue[i++];
                int8_t skip = output_queue[i++];
                printf("IL_CYCLE speed: %d, count: %d, skip: %d\n", speed, count, skip);
            } else if (c == 0xc0) {
                int8_t speed = output_queue[i++];
                int8_t count = output_queue[i++];
                int8_t skip = output_queue[i++];
                printf("IL_ALTER speed: %d, count: %d, skip: %d\n", speed, count, skip);
            } else if (c == 0xe0) {
                int8_t offset = output_queue[i++];
                printf("IL_POP offset: %d\n", offset);
            } else if (c == 0xff) {
                printf("IL_STOP\n");
            }
        } else if (c == 0) {
            printf("EVENT code: 0 = ~\n");
        } else {
            int n = c - 1;
            int octave = (n / 12) + 1;
            int note = n % 12;
            const char *note_char = _NOTES[note];
            printf("EVENT code: %d = %s%d\n", c, note_char, octave);
        }
    }

    printf("\nTest playback (cycles=%d):\n", playback_cycles);
    reset_playback_state();
    for (int cycle = 0; cycle < playback_cycles; cycle++) {
        // iterate playback engine
        update_channels();
        for (int ch = 0; ch < MAX_CHANNELS; ch++) {
            const CycleFrame *frame = channel_cycle_frame[ch];
            int note = channel_note[ch];
            if (note == 0) {
                printf("Cycle %2d: Ch%d: -- Co: %d, Sp:%d Ti:%d %p\n", cycle, ch, frame->count, frame->speed, channel_timer[ch], frame);
            } else {
                int n = note - 1;
                int octave = (n / 12) + 1;
                int note_idx = n % 12;
                const char *note_char = _NOTES[note_idx];
                printf("Cycle %2d: Ch%d: %s%d Co: %d Sp:%d Ti:%d %p\n", cycle, ch, note_char, octave, frame->count, frame->speed, channel_timer[ch], frame);
            }
            // TODO: multi-channel support
            break;
        }
    }

    return 0;
}
