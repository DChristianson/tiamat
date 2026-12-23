
#include <assert.h>
#include <getopt.h>

#include "tiamat.h"
#include "envelope.h"

static const int CYCLES_PER_SECOND = 60;
static const int DEFAULT_PLAYBACK_CYCLES = CYCLES_PER_SECOND * 10; // 10 seconds at 60Hz

static void format_q8_8(speed_t value, char *out, size_t out_size) {
    unsigned int whole = (unsigned int)(value >> 8);
    unsigned int frac = (unsigned int)(((value & 0x00ffu) * 1000u + 128u) / 256u);
    if (frac >= 1000u) {
        whole += 1u;
        frac -= 1000u;
    }
    snprintf(out, out_size, "%u.%03u", whole, frac);
}

// Fixed-seed 16-bit Galois LFSR (the polynomial the cartridges use, without their input mixing),
// so random operators give the same golden output on every host; libc rand() differs by platform.
static uint16_t rng_state = 0xace1u;

uint8_t randbyte(void) {
    if (rng_state & 1u) {
        rng_state = (rng_state >> 1) ^ 0xb400u;
    } else {
        rng_state >>= 1;
    }
    return (uint8_t)rng_state;
}

uint8_t *read_source_stream(FILE *f, size_t *out_len) {
    size_t capacity = 4096;
    size_t length = 0;
    uint8_t *buf = (uint8_t *)malloc(capacity + 1);
    if (!buf) {
        return NULL;
    }

    while (true) {
        if (length == capacity) {
            capacity *= 2;
            uint8_t *next = (uint8_t *)realloc(buf, capacity + 1);
            if (!next) {
                free(buf);
                return NULL;
            }
            buf = next;
        }

        size_t read_bytes = fread(buf + length, 1, capacity - length, f);
        length += read_bytes;

        if (read_bytes == 0) {
            if (ferror(f)) {
                free(buf);
                return NULL;
            }
            break;
        }
    }

    if (length == 0) {
        free(buf);
        return NULL;
    }

    buf[length] = '\0'; // ensure null termination, overwrite eof
    if (out_len) *out_len = length;
    return buf;
}

uint8_t *read_source_file(const char *filename, size_t *out_len) {
    if (strcmp(filename, "-") == 0) {
        return read_source_stream(stdin, out_len);
    }

    FILE *f = fopen(filename, "rb");
    if (!f) return NULL;
    uint8_t *buf = read_source_stream(f, out_len);
    fclose(f);
    return buf;
}

/* lay source lines out on fixed width rows, as the REPL stores them */
uint8_t *layout_source(const uint8_t *src, size_t src_len) {
    static uint8_t grid[REPL_BUFFER_SIZE + 1];
    size_t row = 0;
    size_t col = 0;
    memset(grid, ' ', REPL_BUFFER_SIZE);
    grid[REPL_BUFFER_SIZE] = 0;
    for (size_t i = 0; i < src_len && src[i] != 0; i++) {
        if (src[i] == '\n') {
            row++;
            col = 0;
            continue;
        }
        if (src[i] == '\r') {
            continue;
        }
        /* every row is source; grid[REPL_BUFFER_SIZE] (0) ends it */
        if (row >= REPL_BUFFER_ROWS || col >= REPL_BUFFER_COLS) {
            fprintf(stderr, "Error: source does not fit in %d x %d grid at line %zu\n", REPL_BUFFER_COLS, REPL_BUFFER_ROWS, row + 1);
            return NULL;
        }
        grid[row * REPL_BUFFER_COLS + col++] = src[i];
    }
    return grid;
}

const char* _NOTES[] = {
    " c", "c#", " d", "d#", " e", " f", "f#", " g", "g#", " a", "a#", " b"
};

const char* _VARS[] = {
    "rnd", "  n", "key", "sca", "env", "tun", " v6", " v7"
};

static const char *const _ERROR_CODES[] = {
    "OK",
    "unexpected operator",
    "channel assignment out of bounds",
    "unsupported operator",
    "cycle stack overflow",
    "operator stack overflow",
    "parse tree overflow",
    "unmatched close",
    "program too large",
    "number out of range",
    "channel used twice"
};

char _ALL_NOTES[256][4];

static void init_all_notes(void) {
    int n = 0;
    snprintf(_ALL_NOTES[n], 4, "---"); // rest
    n++;
    while (n < ILT_NOTE_RANGE_END) {
        int octave = ((n - 1) / 12) + 1;
        int note_idx = (n - 1) % 12;
        const char *note_char = _NOTES[note_idx];
        snprintf(_ALL_NOTES[n], 4, "%s%d", note_char, octave);
        n++;
    }
    while (n < ILT_SAMPLE_RANGE_END) {
        int sample_idx = n - ILT_SAMPLE_RANGE_START;
        snprintf(_ALL_NOTES[n], 4, "S%02d", sample_idx + 1);
        n++;
    }
    while (n < ILT_RELATIVE_NOTE_RANGE_END) {
        int note_idx = n & ILT_RELATIVE_NOTE_RANGE_MASK;
        snprintf(_ALL_NOTES[n], 4, "#%02d", note_idx);
        n++;
    }
    while (n < ILT_VAR_RANGE_END) {
        int var_idx = n - ILT_VAR_RANGE_START;
        snprintf(_ALL_NOTES[n], 4, "%s", _VARS[var_idx]);
        n++;
    }
    while (n < ILT_CHANNEL_RANGE_END) {
        int channel_idx = n - ILT_CHANNEL_RANGE_START;
        snprintf(_ALL_NOTES[n], 4, "ch%d", channel_idx);
        n++;
    }
    snprintf(_ALL_NOTES[n], 4, "ben"); // ILT_BEND
    n++;
    snprintf(_ALL_NOTES[n], 4, "fre"); // ILT_FREQ
    n++;
    snprintf(_ALL_NOTES[n], 4, "vol"); // ILT_VOLUME
    n++;
    while (n < 256) {
        snprintf(_ALL_NOTES[n], 4, "x%02x", n);
        n++;
    }
}

static struct option longopts[] = { {"playback-cycles", required_argument, NULL, 'n'}, {0} };

static int queue_offset(const uint8_t *ptr) {
    if (ptr == NULL) {
        return -1;
    }
    return (int)(ptr - playback_buffer);
}

static int stack_depth(const CycleActivation *frame, const int channel) {
    if (frame == NULL) {
        return -1;
    }
    return (int)(frame - &cycle_activations[channel * ACTIVATION_STACK_SIZE / MAX_CHANNELS]);
}

struct PlaybackState {
    bool playing;
    uint8_t note;
    int8_t count;
    speed_t speed;
    uint8_t ticks;
    uint16_t timer;
    uint8_t stack_depth;
    Cursor source_pos;
    int8_t bend;
    uint8_t volume;
    uint8_t env;
    uint8_t env_row;  // the preset playing, * 16
    uint8_t level;    // the envelope's level this frame
    uint8_t tempo_step;
};

/* Scripted paddles, from source comments like "; INPUT: 60 16 31": from frame 60 p0 is 16
   and p1 is 31. Frames must be in order. */
#define MAX_INPUTS 64
struct Input {
    int frame;
    uint8_t value[2];
};
static struct Input inputs[MAX_INPUTS];
static int num_inputs = 0;

static bool parse_inputs(const char *src) {
    for (const char *p = src; (p = strstr(p, "; INPUT:")) != NULL; p++) {
        int frame, p0, p1;
        if (num_inputs == MAX_INPUTS
            || sscanf(p, "; INPUT: %d %d %d", &frame, &p0, &p1) != 3
            || p0 < 0 || p0 > 31 || p1 < 0 || p1 > 31
            || frame < (num_inputs > 0 ? inputs[num_inputs - 1].frame + 1 : 0)) {
            fprintf(stderr, "Error: bad INPUT line %d\n", num_inputs + 1);
            return false;
        }
        inputs[num_inputs++] = (struct Input){ frame, { p0, p1 } };
    }
    return true;
}

int main(int argc, char *argv[]) {
    init_all_notes();

    // parse command line
    int playback_cycles = DEFAULT_PLAYBACK_CYCLES;
    int c;
    while ((c = getopt_long(argc, argv, "n:", longopts, NULL)) != -1) {
        if (c == 'n') playback_cycles = atoi(optarg);
    }
    if (optind >= argc) { fprintf(stderr, "Compile and test tiamat source.\nUsage: %s [-n|--playback-cycles N] filename|-\n", argv[0]); return 1; }
    const char *filename = argv[optind];

    // read source file
    size_t src_len;
    uint8_t *src = read_source_file(filename, &src_len);
    if (!src) {
        fprintf(stderr, "Error: could not read file %s\n", filename);
        return 1;
    }

    uint8_t out[MAX_PROGRAM_SIZE * 2];
    uint8_t src_index[SOURCE_INDEX_SIZE];
    memset(out, 0, sizeof(out));
    memset(src_index, 0, sizeof(src_index));
    uint8_t *grid = layout_source(src, src_len);
    if (!grid) {
        return 1;
    }
    init_context(grid, out, out + MAX_PROGRAM_SIZE, src_index, MAX_PROGRAM_SIZE, REPL_BUFFER_COLS);
    reset_compiler_state();

    printf("Source code (%zu bytes):\n", src_len);
    printf("-----------\n");
    printf("%s\n", src);

    // compile
    while (compile_token() > 0) {
        // check for overflow into backup area
        for (size_t i = MAX_PROGRAM_SIZE; i < (MAX_PROGRAM_SIZE * 2); i++) {
            if (out[i] != 0) {
                printf("Backup[%zu] = %d at token %s, output_queue_length=%d\n", i - MAX_PROGRAM_SIZE, out[i], token, output_queue_length);
                return -1;
            }
        }
    }
    const bool inputs_ok = parse_inputs((const char *)src);
    free(src);
    if (!inputs_ok) {
        return 2;
    }
    if (error_code != 0) {
        fprintf(stderr, "Error %d: %s 0x%02x at index %d\n", error_code, _ERROR_CODES[error_code], error_op, error_index);
        return 1;
    }

    printf("\nCompiled output (%d bytes):\n", output_queue_length);
    printf("---------------\n");
    for (int i = 0; i < output_queue_length;) {
        printf("%03d: ", i);
        uint8_t c = output_queue[i++];
        if (c & 0x80) {
            if (c == IL_CYCLE) {
                speed_t speed = (speed_t)output_queue[i] | ((speed_t)output_queue[i + 1] << 8);
                i += sizeof(speed_t);
                uint8_t count = output_queue[i++];
                uint8_t skip = output_queue[i++];
                char speed_text[16];
                format_q8_8(speed, speed_text, sizeof(speed_text));
                printf("IL_CYCLE speed: %s, count: %u, skip: %u\n", speed_text, count, skip);
            } else if (c == IL_ALTER) {
                uint8_t modulus = output_queue[i++];
                uint8_t index = output_queue[i++];
                printf("IL_ALTER modulus: %d, index: %d\n", modulus, index);
            } else if (c == IL_DBCNE) {
                uint16_t offset = *((uint16_t *)(output_queue + i));
                i += sizeof(uint16_t);
                Cursor next_source_pos = *((Cursor *)(output_queue + i));
                i += sizeof(Cursor);
                printf("IL_DBCNE offset: %d, next_source_pos: %02d/%02d\n", offset, next_source_pos.row, next_source_pos.col);
            } else if (c == IL_BCNE) {
                uint16_t offset = *((uint16_t *)(output_queue + i));
                i += sizeof(uint16_t);
                printf("IL_BCNE offset: %d\n", offset);
            } else if (c == IL_STOP) {
                printf("IL_STOP\n");
            } else if (c == IL_OP_ADD) {
                printf("IL_OP_ADD\n");
            } else if (c == IL_OP_SUB) {
                printf("IL_OP_SUB\n");
            } else if (c == IL_OP_ADD_MOD) {
                printf("IL_OP_ADD_MOD\n");
            } else if (c == IL_OP_SUB_MOD) {
                printf("IL_OP_SUB_MOD\n");
            } else if (c == IL_OP_ADD_OCTAVE) {
                printf("IL_OP_ADD_OCTAVE\n");
            } else if (c == IL_OP_SUB_OCTAVE) {
                printf("IL_OP_SUB_OCTAVE\n");
            } else if (c == IL_OP_ADD_SEMI) {
                printf("IL_OP_ADD_SEMI\n");
            } else if (c == IL_OP_SUB_SEMI) {
                printf("IL_OP_SUB_SEMI\n");
            } else if (c == IL_OP_SET) {
                printf("IL_OP_SET\n");
            } else if (c == IL_OP_BEND) {
                printf("IL_OP_BEND\n");
            } else if (c == IL_OP_BEND_WIDE) {
                printf("IL_OP_BEND_WIDE\n");
            } else if (c == IL_OP_SET_OCTAVE) {
                printf("IL_OP_SET_OCTAVE\n");
            } else {
                printf("IL_UNKNOWN\n");
            }
        } else {
            printf("EVENT code: %d = %s\n", c, _ALL_NOTES[c]);
        }
    }

    printf("\nTest playback (cycles=%d):\n", playback_cycles);
    printf("-------------\n");
    struct PlaybackState *playback_capture = (struct PlaybackState *)calloc((size_t)playback_cycles * MAX_CHANNELS, sizeof(struct PlaybackState));
    memset(playback_capture, 0, sizeof(struct PlaybackState) * playback_cycles * MAX_CHANNELS);

    swap_code_buffers();
    reset_playback_state();
    for (int ch = 0; ch < MAX_CHANNELS; ch++) {
        printf("Channel %d queue_offset: %d\n", ch, queue_offset(channel_playback_queue[ch]));
    }
    
    int next_input = 0;
    for (int cycle = 0; cycle < playback_cycles; cycle++) {
        if (next_input < num_inputs && inputs[next_input].frame == cycle) {
            memcpy(global_inputs, inputs[next_input++].value, sizeof(global_inputs));
        }
        // iterate playback engine
        const int num_playing = update_channels();
        if (num_playing == 0) {
            break;
        }
        update_controls();
        for (int ch = 0; ch < MAX_CHANNELS; ch++) {
            const CycleActivation *frame = channel_cycle_frame[ch];
            struct PlaybackState *state = &playback_capture[cycle * MAX_CHANNELS + ch];
            state->playing = true;//frame->count >= 0;
            state->note = channel_note[ch];
            state->count = frame->count;
            state->speed = frame->speed;
            state->ticks = channel_ticks[ch];
            state->timer = channel_timer[ch];
            state->stack_depth = stack_depth(frame, ch);
            state->source_pos = channel_playback_cursor[ch];
            state->bend = channel_bend[ch];
            state->volume = channel_volume[ch];
            state->env = channel_env[ch];
            state->level = envelope_step(ch);
            state->env_row = env_row[ch];
            state->tempo_step = global_tempo_step;
            if (channel_ticks[ch] != 0xff) {
                channel_ticks[ch]++;
            }
        }
    }

    // emit detailed playback capture; controls are only logged when they change
    int last_volume[MAX_CHANNELS];
    int last_bend[MAX_CHANNELS] = { 0 };
    int last_env[MAX_CHANNELS] = { 0 };
    // levels are logged once a channel plays a preset from 2 up, so the goldens of
    // programs from before presets (env=0 and 1 only) stay as they were
    bool log_levels[MAX_CHANNELS] = { false };
    int last_level[MAX_CHANNELS];
    for (int ch = 0; ch < MAX_CHANNELS; ch++) {
        last_level[ch] = -1;
    }
    for (int ch = 0; ch < MAX_CHANNELS; ch++) {
        last_volume[ch] = VOLUME_MAX;
    }
    int last_tempo_step = TEMPO_DEFAULT * TEMPO_CLOCK_STEP;
    for (int cycle = 0; cycle < playback_cycles; cycle++) {
        int num_playing = 0;
        // tempo is global: log it once, before the channels
        if (playback_capture[cycle * MAX_CHANNELS].playing
                && playback_capture[cycle * MAX_CHANNELS].tempo_step != last_tempo_step) {
            last_tempo_step = playback_capture[cycle * MAX_CHANNELS].tempo_step;
            printf("%03d: tempo %d\n", cycle, last_tempo_step / TEMPO_CLOCK_STEP);
        }
        for (int ch = 0; ch < MAX_CHANNELS; ch++) {
            const struct PlaybackState *state = &playback_capture[cycle * MAX_CHANNELS + ch];
            if (!state->playing) {
                continue;
            }
            num_playing++;
            if (state->volume != last_volume[ch]) {
                last_volume[ch] = state->volume;
                printf("%03d: ch%d volume %d\n", cycle, ch, last_volume[ch]);
            }
            if (state->env != last_env[ch]) {
                last_env[ch] = state->env;
                printf("%03d: ch%d env %d\n", cycle, ch, last_env[ch]);
            }
            if (state->bend != last_bend[ch]) {
                last_bend[ch] = state->bend;
                printf("%03d: ch%d bend %+.3f semitones\n", cycle, ch, (double)last_bend[ch] / BEND_STEPS);
            }
            if (state->ticks == 0) { // only log on first tick of a note for readability
                char speed_text[16];
                format_q8_8(state->speed, speed_text, sizeof(speed_text));
                printf(
                    "%03d: Ch%d: %s Co: %03d Sp:%s Ti:%03d Tm:%04x Sd:%d Sp:%02d/%02d\n",
                    cycle,
                    ch,
                    _ALL_NOTES[state->note],
                    state->count,
                    speed_text,
                    state->ticks,
                    state->timer,
                    state->stack_depth,
                    state->source_pos.row,
                    state->source_pos.col
                );
            }
            if (state->env_row >= 2 * ENV_ROW_SIZE) {
                log_levels[ch] = true;
            }
            if (log_levels[ch] && state->level != last_level[ch]) {
                last_level[ch] = state->level;
                printf("%03d: ch%d level %d\n", cycle, ch, last_level[ch]);
            }
        }
        if (num_playing == 0) {
            printf("%03d: END\n", cycle);
            break;
        }
    }
    
    free(playback_capture);

    return 0;
}
