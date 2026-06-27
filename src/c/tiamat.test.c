
#include <assert.h>
#include <getopt.h>
#include "tiamat.h"

static const int MAX_OUT_BYTES = 256;
static const int CYCLES_PER_SECOND = 60;
static const int DEFAULT_PLAYBACK_CYCLES = CYCLES_PER_SECOND * 10; // 10 seconds at 60Hz

int randint() {
    return rand();
}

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
    buf[fsize] = '\0'; // ensure null termination, overwrite eof
    if (out_len) *out_len = (size_t)fsize;
    return buf;
}

const char* _NOTES[] = {
    " c", "c#", " d", "d#", " e", " f", "f#", " g", "g#", " a", "a#", " b"
};

char _ALL_NOTES[128][4];

static void init_all_notes() {
    int n = 0;
    snprintf(_ALL_NOTES[n], 4, "---"); // IL_NOTE
    while (n < 83) {
        int octave = (n / 12) + 1;
        int note_idx = n % 12;
        const char *note_char = _NOTES[note_idx];
        n++;
        snprintf(_ALL_NOTES[n], 4, "%s%d", note_char, octave);
    }
    while (n < 128) {
        n++;
        snprintf(_ALL_NOTES[n], 4, "S%02d", n - 84);
    }
}

static struct option longopts[] = { {"playback-cycles", required_argument, NULL, 'n'}, {0} };

static int queue_offset(const uint8_t *ptr) {
    if (ptr == NULL) {
        return -1;
    }
    return (int)(ptr - playback_buffer);
}

static int stack_depth(const CycleFrame *frame, const int channel) {
    if (frame == NULL) {
        return -1;
    }
    return (int)(frame - &cycle_activations[channel * ACTIVATION_STACK_SIZE / MAX_CHANNELS]);
}

struct PlaybackState {
    bool playing;
    uint8_t note;
    int8_t count;
    int8_t speed;
    uint8_t ticks;
    uint16_t timer;
    uint8_t stack_depth;
};

int main(int argc, char *argv[]) {
    init_all_notes();

    // parse command line
    int playback_cycles = DEFAULT_PLAYBACK_CYCLES;
    int c;
    while ((c = getopt_long(argc, argv, "n:", longopts, NULL)) != -1) {
        if (c == 'n') playback_cycles = atoi(optarg);
    }
    if (optind >= argc) { fprintf(stderr, "Compile and test tiamat source.\nUsage: %s [-n|--playback-cycles N] filename\n", argv[0]); return 1; }
    const char *filename = argv[optind];

    // read source file
    size_t src_len;
    uint8_t *src = read_source_file(filename, &src_len);
    if (!src) {
        fprintf(stderr, "Error: could not read file %s\n", filename);
        return 1;
    }

    uint8_t out[MAX_OUT_BYTES];
    uint8_t backup[MAX_OUT_BYTES];
    memset(out, 0, sizeof(out));
    memset(backup, 0, sizeof(backup));
    init_context(src, out, backup, MAX_PROGRAM_SIZE, 0);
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
    free(src);
    if (error_code != 0) {
        fprintf(stderr, "Error: %d (%c) at index %d\n", error_code, error_op, error_index);
        return 1;
    }

    printf("Compiled output (%d bytes):\n", output_queue_length);
    for (int i = 0; i < output_queue_length;) {
        printf("%03d: ", i);
        uint8_t c = output_queue[i++];
        if (c & 0x80) {
            if (c == IL_CYCLE) {
                int8_t speed = output_queue[i++];
                int8_t count = output_queue[i++];
                int8_t skip = output_queue[i++];
                printf("IL_CYCLE speed: %d, count: %d, skip: %d\n", speed, count, skip);
            } else if (c == IL_ALTER) {
                int8_t speed = output_queue[i++];
                int8_t count = output_queue[i++];
                int8_t skip = output_queue[i++];
                int8_t index = output_queue[i++];
                printf("IL_ALTER speed: %d, count: %d, skip: %d, index: %d\n", speed, count, skip, index);
            } else if (c == IL_DBCNE) {
                uint8_t offset = output_queue[i++];
                printf("IL_DBCNE offset: %d\n", offset);
            } else if (c == IL_BCNE) {
                uint8_t offset = output_queue[i++];
                printf("IL_BCNE offset: %d\n", offset);
            } else if (c == IL_STOP) {
                printf("IL_STOP\n");
            }
        } else {
            printf("EVENT code: %d = %s\n", c, _ALL_NOTES[c]);
        }
    }

    printf("\nTest playback (cycles=%d):\n", playback_cycles);
    struct PlaybackState *playback_capture = (struct PlaybackState *)malloc(sizeof(struct PlaybackState) * playback_cycles * MAX_CHANNELS);
    memset(playback_capture, 0, sizeof(struct PlaybackState) * playback_cycles * MAX_CHANNELS);

    swap_code_buffers();
    reset_playback_state();
    printf("Channel 0 queue_offset: %d\n", queue_offset(channel_playback_queue[0]));
    printf("Channel 1 queue_offset: %d\n", queue_offset(channel_playback_queue[1]));
    
    for (int cycle = 0; cycle < playback_cycles; cycle++) {
        // iterate playback engine
        const int num_playing = update_channels();
        if (num_playing == 0) {
            break;
        }
        for (int ch = 0; ch < MAX_CHANNELS; ch++) {
            const CycleFrame *frame = channel_cycle_frame[ch];
            struct PlaybackState *state = &playback_capture[cycle * MAX_CHANNELS + ch];
            state->playing = true;//frame->count >= 0;
            state->note = channel_note[ch];
            state->count = frame->count;
            state->speed = frame->speed;
            state->ticks = channel_ticks[ch];
            state->timer = channel_timer[ch];
            state->stack_depth = stack_depth(frame, ch);
            channel_ticks[ch]++;
        }
    }

    // emit detailed playback capture
    for (int cycle = 0; cycle < playback_cycles; cycle++) {
        int num_playing = 0;
        for (int ch = 0; ch < MAX_CHANNELS; ch++) {
            const struct PlaybackState *state = &playback_capture[cycle * MAX_CHANNELS + ch];
            if (!state->playing) {
                continue;
            }
            num_playing++;
            if (state->ticks != 0) {
                continue; // only log on first tick of a note for readability
            }
            printf(
                "%03d: Ch%d: %s Co: %03d Sp:%03d Ti:%03d Tm:%04x Sd:%d\n",
                cycle,
                ch,
                _ALL_NOTES[state->note],
                state->count,
                state->speed,
                state->ticks,
                state->timer,
                state->stack_depth
            );
            channel_ticks[ch]++;
        }
        if (num_playing == 0) {
            printf("%03d: END\n", cycle);
            break;
        }
    }
    
    free(playback_capture);

    return 0;
}
