/*
 * TIAMAT compiler and IL interpreter.
 * - read_token/parse_token read source text from token_src
 * - compile_token consumes one token and appends byte-packed IL to output_queue
 * - update_channels interprets the IL in playback_buffer, one tick per call
 *
 * Notes:
 * - Uses fixed-size buffers for simplicity and portability to cc65 and ARM GCC.
 * - IL instructions are a one byte code followed by the operands of the packed
 *   structs below (16-bit operands are little-endian).
 */

#include "tiamat.h"
#include "scales.h"
#include "envelope.h"

#if ENVELOPE_PRESETS
#define ENVELOPE_CUT(ch) envelope_cut(ch)
#else
#define ENVELOPE_CUT(ch)
#endif


typedef struct __PACKED__ {
    uint8_t il_code;
} Event;

typedef struct __PACKED__ {
    uint8_t il_code;
    speed_t speed;
    int8_t count;
    uint8_t skip;
} Cycle;

typedef struct __PACKED__ {
    uint8_t il_code;
    uint8_t modulus; // number of branches
    uint8_t index; // last count index used by alternation
} Alter;

typedef struct __PACKED__ {
    uint8_t il_code;
    offset_t offset; // jump offset within the compiled event stream
} Branch;

typedef struct __PACKED__ {
    uint8_t il_code;
    offset_t offset; // jump offset to the next alternator branch
    Cursor next_source_pos; // ending source position
} DBranch;

typedef struct __PACKED__ {
    uint8_t instruction_count;
    uint8_t cycle_weight;
    Cycle*  cycle; // current cycle instruction
    DBranch* last_branch;
    uint8_t parse_tree_offset; // offset of the last expression in the parse tree for this cycle
} ParseContext;

const uint8_t *token_src;
// source position of the first character of the current token
Cursor token_src_cursor;
offset_t token_src_index;
offset_t token_src_next_line_index;
offset_t token_src_line_length;
uint8_t *output_queue;
uint8_t *playback_buffer;
uint8_t *source_index;
offset_t output_queue_length;
offset_t output_queue_capacity;
char token[MAX_TOKEN_LEN];
// source positions of the two most recent source index marks, so operands that
// are folded into an operator can be unmarked
Cursor last_source_marks[2];
// last row with a source index mark, so the playback cursor search stops at the end of the program
uint8_t source_last_row;
token_code_t token_code;

uint8_t error_code;
uint8_t error_op;
offset_t error_index;

int16_t channel_compile_index[MAX_CHANNELS];
// where each channel of the playing program starts, so compiling the next one
// does not move the loop point of this one
static int16_t channel_playback_start[MAX_CHANNELS];
static Cursor channel_playback_start_cursor[MAX_CHANNELS];
static uint8_t compile_complete; // the output queue holds a whole program

uint8_t *channel_playback_queue[MAX_CHANNELS];
uint8_t *channel_playback_index[MAX_CHANNELS];
Cursor channel_playback_cursor[MAX_CHANNELS];
CycleActivation *channel_cycle_frame[MAX_CHANNELS];

uint8_t channel_note[MAX_CHANNELS];
uint8_t channel_last_note[MAX_CHANNELS];
uint8_t channel_key[MAX_CHANNELS];
uint8_t channel_scale[MAX_CHANNELS];
uint8_t channel_env[MAX_CHANNELS];
uint8_t channel_tuning[MAX_CHANNELS];
uint8_t channel_ticks[MAX_CHANNELS];
uint8_t channel_decay_shift[MAX_CHANNELS];
uint16_t channel_timer[MAX_CHANNELS];
Cursor channel_start_cursor[MAX_CHANNELS];
uint16_t global_clock;
uint8_t global_tempo_step; // global_clock advance per frame, tempo * TEMPO_CLOCK_STEP
uint8_t global_inputs[2]; // hardware inputs
int8_t channel_bend[MAX_CHANNELS];
uint8_t channel_volume[MAX_CHANNELS];
// what bends the channel's current note instead of its bend and freq settings: 0 for nothing, or an input or number event code,
// with the high bit set for the wide range
#define BEND_SOURCE_WIDE 0x80
static uint8_t channel_bend_source[MAX_CHANNELS];
// the channel's settings: 0 for nothing, or an input or number event code
static uint8_t channel_bend_setting[MAX_CHANNELS];
static uint8_t channel_freq_setting[MAX_CHANNELS];
static uint8_t channel_volume_setting[MAX_CHANNELS];

uint8_t operator_stack[OPERATOR_STACK_SIZE];
uint8_t operator_sp;

#ifdef __CC65__
#pragma bss-name (push, "TIAMAT")
#endif


ParseContext parse_stack[PARSE_STACK_SIZE];
ParseContext *cycle_sp;
offset_t parse_tree[PARSE_TREE_SIZE];

#ifdef __CC65__
#pragma bss-name (pop)
#endif

#define COMMENT_CHAR ';'

#define CODE_TYPE_UNUSED 0
#define CODE_TYPE_WHITESPACE 1
#define CODE_TYPE_EVENT_VAR 2
#define CODE_TYPE_OPEN_CLOSE 3
#define CODE_TYPE_MODIFIER 4
#define CODE_TYPE_OPERATOR 5
#define CODE_TYPE_REST 6

static const uint8_t CODE_TYPE[256] = {
    0, 0, 0, 0,
    0, 0, 0, 0,
    0,
    CODE_TYPE_WHITESPACE, /* '\t' */
    CODE_TYPE_WHITESPACE, /* '\n' */
    0, 0,
    CODE_TYPE_WHITESPACE, /* '\r' */
    0, 0,

    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,

    CODE_TYPE_WHITESPACE, /* ' ' */
    CODE_TYPE_OPERATOR,   /* '!' */
    CODE_TYPE_UNUSED,     /* '"' */
    CODE_TYPE_EVENT_VAR,  /* '#' */
    CODE_TYPE_UNUSED,     /* '$' */
    CODE_TYPE_MODIFIER,   /* '%' */
    CODE_TYPE_WHITESPACE, /* '&' */
    CODE_TYPE_WHITESPACE, /* '\'' */
    CODE_TYPE_UNUSED,     /* '(' */
    CODE_TYPE_UNUSED,     /* ')' */
    CODE_TYPE_OPERATOR,   /* '*' */
    CODE_TYPE_OPERATOR,   /* '+' */
    CODE_TYPE_UNUSED,     /* ',' */
    CODE_TYPE_OPERATOR,   /* '-' */
    CODE_TYPE_UNUSED,     /* '.' */
    CODE_TYPE_UNUSED,     /* '/' */

    CODE_TYPE_EVENT_VAR,  /* '0' */
    CODE_TYPE_EVENT_VAR,  /* '1' */
    CODE_TYPE_EVENT_VAR,  /* '2' */
    CODE_TYPE_EVENT_VAR,  /* '3' */
    CODE_TYPE_EVENT_VAR,  /* '4' */
    CODE_TYPE_EVENT_VAR,  /* '5' */
    CODE_TYPE_EVENT_VAR,  /* '6' */
    CODE_TYPE_EVENT_VAR,  /* '7' */
    CODE_TYPE_EVENT_VAR,  /* '8' */
    CODE_TYPE_EVENT_VAR,  /* '9' */
    CODE_TYPE_OPERATOR,   /* ':' */
    CODE_TYPE_UNUSED,     /* ';' */
    CODE_TYPE_OPEN_CLOSE, /* '<' */
    CODE_TYPE_OPERATOR,   /* '=' */
    CODE_TYPE_OPEN_CLOSE, /* '>' */
    CODE_TYPE_OPERATOR,   /* '?' */

    CODE_TYPE_OPERATOR,   /* '@' */
    CODE_TYPE_EVENT_VAR,  /* 'A' */
    CODE_TYPE_EVENT_VAR,  /* 'B' */
    CODE_TYPE_EVENT_VAR,  /* 'C' */
    CODE_TYPE_EVENT_VAR,  /* 'D' */
    CODE_TYPE_EVENT_VAR,  /* 'E' */
    CODE_TYPE_EVENT_VAR,  /* 'F' */
    CODE_TYPE_EVENT_VAR,  /* 'G' */
    CODE_TYPE_EVENT_VAR,  /* 'H' */
    CODE_TYPE_EVENT_VAR,  /* 'I' */
    CODE_TYPE_EVENT_VAR,  /* 'J' */
    CODE_TYPE_EVENT_VAR,  /* 'K' */
    CODE_TYPE_EVENT_VAR,  /* 'L' */
    CODE_TYPE_EVENT_VAR,  /* 'M' */
    CODE_TYPE_EVENT_VAR,  /* 'N' */
    CODE_TYPE_EVENT_VAR,  /* 'O' */

    CODE_TYPE_EVENT_VAR,  /* 'P' */
    CODE_TYPE_EVENT_VAR,  /* 'Q' */
    CODE_TYPE_EVENT_VAR,  /* 'R' */
    CODE_TYPE_EVENT_VAR,  /* 'S' */
    CODE_TYPE_EVENT_VAR,  /* 'T' */
    CODE_TYPE_EVENT_VAR,  /* 'U' */
    CODE_TYPE_EVENT_VAR,  /* 'V' */
    CODE_TYPE_EVENT_VAR,  /* 'W' */
    CODE_TYPE_EVENT_VAR,  /* 'X' */
    CODE_TYPE_EVENT_VAR,  /* 'Y' */
    CODE_TYPE_EVENT_VAR,  /* 'Z' */
    CODE_TYPE_OPEN_CLOSE, /* '[' */
    CODE_TYPE_UNUSED,     /* '\\' */
    CODE_TYPE_OPEN_CLOSE, /* ']' */
    CODE_TYPE_MODIFIER,   /* '^' */
    CODE_TYPE_UNUSED,     /* '_' */

    CODE_TYPE_UNUSED,     /* '`' */
    CODE_TYPE_EVENT_VAR,  /* 'a' */
    CODE_TYPE_EVENT_VAR,  /* 'b' */
    CODE_TYPE_EVENT_VAR,  /* 'c' */
    CODE_TYPE_EVENT_VAR,  /* 'd' */
    CODE_TYPE_EVENT_VAR,  /* 'e' */
    CODE_TYPE_EVENT_VAR,  /* 'f' */
    CODE_TYPE_EVENT_VAR,  /* 'g' */
    CODE_TYPE_EVENT_VAR,  /* 'h' */
    CODE_TYPE_EVENT_VAR,  /* 'i' */
    CODE_TYPE_EVENT_VAR,  /* 'j' */
    CODE_TYPE_EVENT_VAR,  /* 'k' */
    CODE_TYPE_EVENT_VAR,  /* 'l' */
    CODE_TYPE_EVENT_VAR,  /* 'm' */
    CODE_TYPE_EVENT_VAR,  /* 'n' */
    CODE_TYPE_EVENT_VAR,  /* 'o' */

    CODE_TYPE_EVENT_VAR,  /* 'p' */
    CODE_TYPE_EVENT_VAR,  /* 'q' */
    CODE_TYPE_EVENT_VAR,  /* 'r' */
    CODE_TYPE_EVENT_VAR,  /* 's' */
    CODE_TYPE_EVENT_VAR,  /* 't' */
    CODE_TYPE_EVENT_VAR,  /* 'u' */
    CODE_TYPE_EVENT_VAR,  /* 'v' */
    CODE_TYPE_EVENT_VAR,  /* 'w' */
    CODE_TYPE_EVENT_VAR,  /* 'x' */
    CODE_TYPE_EVENT_VAR,  /* 'y' */
    CODE_TYPE_EVENT_VAR,  /* 'z' */
    CODE_TYPE_UNUSED,     /* '{' */
    CODE_TYPE_MODIFIER,   /* '|' */
    CODE_TYPE_UNUSED,     /* '}' */
    CODE_TYPE_REST,       /* '~' */
    CODE_TYPE_UNUSED,     /* DEL */

    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,

    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,

    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,

    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,

    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,

    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,

    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,

    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0
};


static uint8_t precedence_of(uint8_t op) {
    return op & 0x70;
}

static bool should_play_event(uint8_t skip) {
    if (skip == 0) {
        return true;
    }
    /* skip starts at 1 for the first '?', so use skip+1 as the denominator. */
    return (randbyte() % (uint8_t)(skip + 1)) == 0;
}

static void error(uint8_t code, uint8_t op, offset_t index) {
    error_code = code;
    error_op = op;
    error_index = index; // token index in the source stream
}

static void reset_controls(void) {
    static uint8_t i;
    for (i = 0; i < MAX_CHANNELS; i++) {
        channel_bend_source[i] = 0;
        channel_bend_setting[i] = 0;
        channel_freq_setting[i] = 0;
        channel_volume_setting[i] = 0;
        channel_bend[i] = 0;
        channel_volume[i] = VOLUME_MAX;
    }
}

void init_context(const uint8_t *src, uint8_t *dst_r, uint8_t *dst_s, uint8_t *dst_i, offset_t queue_cap, offset_t line_length) {
    uint8_t i;
    token_src = src;
    output_queue = dst_r;
    playback_buffer = dst_s;  
    source_index = dst_i;
    output_queue_capacity = queue_cap;
    token_src_line_length = line_length;
    for (i = 0; i < MAX_CHANNELS; i++) {
        channel_note[i] = 0;
        channel_last_note[i] = ILT_KEY_DEFAULT;
        channel_key[i] = ILT_KEY_DEFAULT;
        channel_scale[i] = 0;
        channel_env[i] = 0;
        channel_tuning[i] = 0;
        channel_playback_start[i] = -1;
    }
    reset_controls();
    memset(channel_playback_queue, 0, sizeof(channel_playback_queue));
}

void reset_compiler_state(void) {
    uint8_t i;
    // BUGBUG: could be more efficient to do a single memset of all compiler vars, but this is more explicit
    error_code = 0;
    compile_complete = 0;
    operator_sp = 0;
    output_queue_length = 0;
    token_src_cursor.row = 0;
    token_src_cursor.col = 0;
    token_src_index = 0;
    token_src_next_line_index = token_src_line_length;

    // reset the parse stack
    cycle_sp = parse_stack;
    cycle_sp->instruction_count = 0;
    cycle_sp->cycle_weight = 0;
    cycle_sp->cycle = 0;
    cycle_sp->last_branch = 0;
    cycle_sp->parse_tree_offset = 0;

    memset(source_index, 0, SOURCE_INDEX_SIZE);
    source_last_row = 0;

    // anything before the first channel label is ch0; the other channels start empty
    for (i = 0; i < MAX_CHANNELS; i++) {
        channel_compile_index[i] = -1;
        // just before position 0, so advancing the playback cursor finds an event at 0
        channel_start_cursor[i].row = 0;
        channel_start_cursor[i].col = -1;
    }
    channel_compile_index[0] = 0;
}

/* Tokenize: returns 0 at the end of input, otherwise nonzero */
int8_t read_token(void) {
    // static: cc65 is much faster with these out of the C stack, and this is not reentrant
    static uint8_t c; // unsigned, it indexes CODE_TYPE
    static uint8_t tlen;

    while (token_src_line_length > 0 && token_src_next_line_index <= token_src_index) {
        token_src_cursor.row++;
        token_src_next_line_index += token_src_line_length;
    }

    // the whole buffer is source; token_src[REPL_BUFFER_SIZE] is a 0 that ends it, so the
    // scans below (comments, whitespace, names, a comment's jump to the next row) stop there
    if (token_src_index >= REPL_BUFFER_SIZE) {
        return 0; // end of input
    }
    c = token_src[token_src_index++];

    /* comment: skip to end of line */
    while (c == COMMENT_CHAR) {
        if (token_src_line_length > 0) {
            token_src_index = token_src_next_line_index;
            token_src_next_line_index += token_src_line_length;
            c = token_src[token_src_index++];
            
        } else {
            do {
                c = token_src[token_src_index++];
            } while (c != '\n' && c != '\0');

        }
        token_src_cursor.row++;
    }
    token_src_cursor.col = (token_src_index - 1) - (token_src_next_line_index - token_src_line_length);

    if (c == 0) {
        token[0] = 0;
        return 0; /* end of input */
    }

    /* open/close characters are standalone tokens */
    if (CODE_TYPE[c] == CODE_TYPE_OPEN_CLOSE) {
        token[0] = c;
        if (c == '<' && token_src_index < REPL_BUFFER_SIZE && token_src[token_src_index] == '?') {
            token[1] = '?';
            token[2] = '\0';
            token_src_index++; // consume '?'
            return 1;
        }
        token[1] = '\0';
        return 1;
    }

    if (CODE_TYPE[c] == CODE_TYPE_WHITESPACE) {
        do {
            c = token_src[token_src_index++];
        } while (CODE_TYPE[c] == CODE_TYPE_WHITESPACE);
        --token_src_index; /* put back last read char */
        token[0] = ' ';
        token[1] = '\0';
        return 1;
    }

    if (CODE_TYPE[c] == CODE_TYPE_MODIFIER) {
        token[0] = c;
        if (token_src_index < REPL_BUFFER_SIZE) {
            c = token_src[token_src_index];
            if (CODE_TYPE[c] == CODE_TYPE_OPERATOR) {
                token[1] = c;
                token[2] = '\0';
                token_src_index++; // consume operator
                return 2;
            }
            if (token[0] == '|') {
                // |~ and ||~
                tlen = 1;
                if (c == '|') {
                    token[tlen++] = c;
                    c = token_src[token_src_index + 1];
                }
                if (c == '~') {
                    token[tlen] = c;
                    token[tlen + 1] = '\0';
                    token_src_index += tlen;
                    return tlen + 1;
                }
            }
        }
        token[1] = '\0';
        return 1;
    }

    if (CODE_TYPE[c] == CODE_TYPE_OPERATOR || CODE_TYPE[c] == CODE_TYPE_REST) {
        token[0] = c;
        token[1] = '\0';
        return 1;
    }

    tlen = 0;
    while (c != 0 && CODE_TYPE[c] == CODE_TYPE_EVENT_VAR) {
        if (tlen < MAX_TOKEN_LEN - 1) {
            token[tlen++] = c;
        }
        c = token_src[token_src_index++];
    }
    --token_src_index; // back up
    token[tlen] = '\0';
    return tlen;
}

/* Convert a token string to an 8-bit token code. Returns 0 for invalid tokens. */
token_code_t parse_token(void) {
    // static: cc65 is much faster with these out of the C stack, and this is not reentrant
    static char c;
    static int8_t octave;
    static uint8_t i;
    static uint8_t v;
    c = token[0];

    if (c == 0) {
        return TOKEN_CODE_EOF; // end of input
    }

    if (c == ' ') {
        return TOKEN_CODE_WHITESPACE;
    }

    if (c == '~') {
        return 0;
    }

    if (c >= '0' && c <= '9') {
        v = c - '0';
        for (i = 1; token[i] != '\0'; i++) {
            c = token[i];
            if (c >= '0' && c <= '9') {
                v = v * 10 + (c - '0');
            } else {
                return 0; // invalid character in number
            }
            if (v > ILT_RELATIVE_NOTE_RANGE_MASK) {
                break; // stop before v can wrap
            }
        }
        if (v > ILT_RELATIVE_NOTE_RANGE_MASK) {
            // a number event holds 0..15; compile_token stops on the error
            error(ERROR_NUMBER_OUT_OF_RANGE, 0, token_src_index);
            return 0;
        }
        return ILT_RELATIVE_NOTE_RANGE_START + v;
    }

    if (c == 'r' && token[1] == 'a') {
        return ILT_RAND_NOTE;
    } else if (c == 'n' && token[1] == '\0') {
        return ILT_LAST_NOTE;
    } else if ((c == 'e' && token[1] == 'n') || (c == 'a' && token[1] == 'd')) {
        return ILT_ENV; // env=, or adsr= (its older name)
    } else if (c == 'k' && token[1] == 'e') {
        return ILT_KEY;
    } else if (c == 't' && token[1] == 'u') {
        return ILT_TUNING;
    } else if (c == 't' && token[1] == 'e') {
        return ILT_TEMPO; // write only: read as a value it is a random note
    } else if (c == 's' && token[1] == 'c') {
        return ILT_SCALE;
    } else if (c == 'v' && token[1] == 'o') {
        return ILT_VOLUME;
    } else if (c == 'b' && token[1] == 'e') {
        return ILT_BEND; // before the note names
    } else if (c == 'f' && token[1] == 'r') {
        return ILT_FREQ;
    } else if (c == 'p' && token[1] == '0') {
        return ILT_INPUT_0;
    } else if (c == 'p' && token[1] == '1') {
        return ILT_INPUT_1; 
    }

    if (token[0] == 'k' && token[1] == 'd') {
        return 85; // kick
    } else if (token[0] == 'b' && token[1] == 'd') {
        return 85; // kick
    } else if (token[0] == 'h' && token[1] == 'h') {
        return 86; // hihat
    } else if (token[0] == 's' && (token[1] == 'n' || token[1] == 'd')) {
        return 87; // snare
    } else if (token[0] == 'c' && token[1] == 'r') {
        return 88; // crash
    } else if (token[0] == 'r' && token[1] == 'd') {
        return 89; // ride
    } else if (token[0] == 'c' && token[1] == 'h' && token[2] >= '0' && token[2] < '8') {
        v = ILT_CHANNEL_RANGE_START + (token[2] - '0');
        return v < ILT_CHANNEL_RANGE_END ? v : 0;
    }

    if (c >= 'a' && c <= 'g') {
        switch (c) {
            case 'c': v = 1; break;
            case 'd': v = 3; break;
            case 'e': v = 5; break;
            case 'f': v = 6; break;
            case 'g': v = 8; break;
            case 'a': v = 10; break;
            default: v = 12; break; // 'b'
        }
        c = token[1];
        if (c == 's' || c == '#') {
            v += 1;   
            c = token[2];
        }
        // assigning a note value based on c4
        // could use a relative value based on current key but would need to do scale math
        octave = 3; // default octave-1
        if (c == '0') {
            return 0; // octave 0 is below the note range: a rest
        }
        if (c >= '1' && c <= '9') {
            octave = c - '0' - 1;
        }
        v += MUL_12[octave];
        if (v >= ILT_NOTE_RANGE_END) {
            return 0; // out of range
        }
        return v;
    }

    // operators and other tokens occupy the range 0x80-0xff

    if (token[0] == '<' && token[1] == '\0') return TOKEN_CODE_OPEN_ALTER;
    if (token[0] == '<' && token[1] == '?' && token[2] == '\0') return TOKEN_CODE_OPEN_CHOOSE;
    if (token[0] == '>' && token[1] == '\0') return TOKEN_CODE_CLOSE_ALTER;
    if (token[0] == '[' && token[1] == '\0') return TOKEN_CODE_OPEN_CYCLE;
    if (token[0] == ']' && token[1] == '\0') return TOKEN_CODE_CLOSE_CYCLE;

    if (token[0] == ':' && token[1] == '\0') return TOKEN_CODE_CHANNEL;
    if (token[0] == '=' && token[1] == '\0') return TOKEN_CODE_ASSIGN;
    if (token[0] == '+' && token[1] == '\0') return TOKEN_CODE_ADD;
    if (token[0] == '-' && token[1] == '\0') return TOKEN_CODE_SUB;
    if (token[0] == '?' && token[1] == '\0') return TOKEN_CODE_SKIP;
    if (token[0] == '*' && token[1] == '\0') return TOKEN_CODE_MULTIPLY;
    if (token[0] == '@' && token[1] == '\0') return TOKEN_CODE_STRETCH;
    if (token[0] == '!' && token[1] == '\0') return TOKEN_CODE_REPEAT;

    if (token[0] == '^' && token[1] == '\0') return TOKEN_CODE_SET_OCTAVE;
    if (token[0] == '^' && token[1] == '+' && token[2] == '\0') return TOKEN_CODE_ADD_OCTAVE;
    if (token[0] == '^' && token[1] == '-' && token[2] == '\0') return TOKEN_CODE_SUB_OCTAVE;
    if (token[0] == '|' && token[1] == '+' && token[2] == '\0') return TOKEN_CODE_ADD_SEMI;
    if (token[0] == '|' && token[1] == '-' && token[2] == '\0') return TOKEN_CODE_SUB_SEMI;
    if (token[0] == '|' && token[1] == '~' && token[2] == '\0') return TOKEN_CODE_BEND;
    if (token[0] == '|' && token[1] == '|' && token[2] == '~') return TOKEN_CODE_BEND_WIDE;
    if (token[0] == '%' && token[1] == '+' && token[2] == '\0') return TOKEN_CODE_ADD_MOD;
    if (token[0] == '%' && token[1] == '-' && token[2] == '\0') return TOKEN_CODE_SUB_MOD;

    return 0; // unrecognized token
}

static speed_t cycle_speed_div(speed_t speed, uint8_t divisor) {
    // Divide a cycle speed by a compile-time divisor.
    if (divisor == 0) {
        // TODO: error?
        return speed;
    }
    return speed / divisor;
}

static speed_t cycle_speed_mul(speed_t speed, uint8_t multiplier) {
    // Multiply a cycle speed by a compile-time multiplier.
    return speed * multiplier;
}

/* byte offset of each row in the source index, avoids a multiply on the 6502 */
/* (entries past REPL_BUFFER_ROWS may wrap, they are never used) */
/* one byte on the cartridges; the host test build has a bigger grid */
#if SOURCE_INDEX_SIZE > 256
typedef uint16_t source_offset_t;
#else
typedef uint8_t source_offset_t;
#endif
#define SRO(r) ((source_offset_t)((r) * SOURCE_ROW_BYTES))
static const source_offset_t SOURCE_ROW_OFFSET[32] = {
    SRO(0),  SRO(1),  SRO(2),  SRO(3),  SRO(4),  SRO(5),  SRO(6),  SRO(7),
    SRO(8),  SRO(9),  SRO(10), SRO(11), SRO(12), SRO(13), SRO(14), SRO(15),
    SRO(16), SRO(17), SRO(18), SRO(19), SRO(20), SRO(21), SRO(22), SRO(23),
    SRO(24), SRO(25), SRO(26), SRO(27), SRO(28), SRO(29), SRO(30), SRO(31)
};
#if REPL_BUFFER_ROWS > 32
#error "SOURCE_ROW_OFFSET needs REPL_BUFFER_ROWS <= 32"
#endif

static const uint8_t BIT_CLEAR[8] = {0xfe, 0xfd, 0xfb, 0xf7, 0xef, 0xdf, 0xbf, 0x7f};

/* remove the most recent source index mark, for an event token folded into an operator */
static void unmark_last_source_event(void) {
    uint8_t col = last_source_marks[0].col;
    source_index[SOURCE_ROW_OFFSET[(uint8_t)last_source_marks[0].row] + (col >> 3)] &= BIT_CLEAR[col & 7];
    last_source_marks[0] = last_source_marks[1];
}


static const uint8_t BIT_SET[8] = {0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80};


static void mark_source_event(int8_t row, int8_t col) {
    last_source_marks[1] = last_source_marks[0];
    last_source_marks[0].row = row;
    last_source_marks[0].col = col;
    source_index[SOURCE_ROW_OFFSET[(uint8_t)row] + ((uint8_t)col >> 3)] |= BIT_SET[col & 7];
    if ((uint8_t)row > source_last_row) {
        source_last_row = row;
    }
}

/* point the pending alternator branch at the current output position and the
   source position of the next branch */
static void patch_last_branch(void) {
    DBranch *branch = cycle_sp->last_branch;
    if (branch != 0) {
        branch->offset = (offset_t)(output_queue_length);
        // just before the current token, so advancing the playback cursor finds the
        // next branch's first event (wraps to 0xffff at position 0, advancing wraps back)
        branch->next_source_pos = token_src_cursor;
        branch->next_source_pos.col -= 1;
    }
}

/* Room for n more IL bytes, or ERROR_PROGRAM_TOO_LARGE. Called just before each write, with what
   that write adds, so a program can use the whole buffer and nothing is written past it. */
static int8_t reserve(uint8_t n) {
    if (output_queue_length + n > output_queue_capacity) {
        error(ERROR_PROGRAM_TOO_LARGE, 0, token_src_index);
        return -1;
    }
    return 0;
}

static int8_t apply_operator(token_code_t op) {
    uint8_t *cycle_start;
    uint8_t multiplier;
    uint8_t evt;
    Cycle *cycle;
    Branch *bcne;
    offset_t prior; // an output offset (a program passes 255 bytes), or a channel token
    
    TIAMAT_DEBUG("apply_operator: operator %02x at index %d, output_queue_length=%d, cycle_sp=%d, parse_tree_offset=%d, parse_tree[parse_tree_offset-1]=%d,  parse_tree[parse_tree_offset-2]=%d \n", op, token_src_index, output_queue_length, (int)(cycle_sp - parse_stack), cycle_sp->parse_tree_offset, parse_tree[cycle_sp->parse_tree_offset - 1], parse_tree[cycle_sp->parse_tree_offset - 2]);

    if (op == TOKEN_CODE_WHITESPACE) {
        return 0; /* no-op */
    }

    if (op == TOKEN_CODE_STRETCH) {
        /* weight */
        /* TODO: needs to trickle up? */
        /* TODO: should this be a divide? */
        multiplier = output_queue[--output_queue_length];
        TIAMAT_ASSERT(output_queue_length == parse_tree[cycle_sp->parse_tree_offset - 1]); // sanity check
        multiplier = multiplier & 0x0f; // KLUDGE: relative number event
        if (multiplier == 0) {
            error(ERROR_NUMBER_OUT_OF_RANGE, op, token_src_index);
            return -1;
        }
        bcne = (Branch *)(output_queue + output_queue_length - sizeof(Branch));
        if (bcne->il_code == IL_BCNE) {
            /* existing cycle, reduce cycle speed */
            cycle = (Cycle *)(output_queue + bcne->offset - sizeof(Cycle));
            TIAMAT_ASSERT((uint8_t *)cycle == parse_tree[cycle_sp->parse_tree_offset - 2] + output_queue); // sanity check
            cycle->speed = cycle_speed_div(cycle->speed, multiplier);
        } else {
            /* create a new cycle with one event: [evt n] becomes [CYCLE evt BCNE] */
            if (reserve(sizeof(Cycle) + sizeof(Branch) - 1)) return -1;
            evt = output_queue[--output_queue_length];
            TIAMAT_ASSERT(parse_tree[cycle_sp->parse_tree_offset - 2] == output_queue_length); // sanity check
            cycle = (Cycle *)(output_queue + output_queue_length);
            cycle->il_code = IL_CYCLE;
            cycle->speed = cycle_speed_div(SPEED_1, multiplier);
            cycle->count = 1;
            cycle->skip = 0;
            output_queue_length += sizeof(Cycle);
            cycle_start = output_queue + output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (Branch *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = (offset_t)(cycle_start - output_queue);
            output_queue_length += sizeof(Branch);
        }
        cycle_sp->instruction_count -= 1;
        unmark_last_source_event();
        // add the total event weight
        cycle_sp->cycle_weight += multiplier - 2;
        // pop the multiplier from the parse tree (it's been folded into the cycle)
        cycle_sp->parse_tree_offset -= 1; 
        return 1;
    }

    if (op == TOKEN_CODE_REPEAT) {
        /* repeat plays an event multiple times without increasing speed */
        multiplier = output_queue[--output_queue_length];
        TIAMAT_ASSERT(output_queue_length == parse_tree[cycle_sp->parse_tree_offset - 1]); // sanity check
        multiplier = multiplier & 0x0f; // KLUDGE: relative number event
        if (multiplier == 0) {
            error(ERROR_NUMBER_OUT_OF_RANGE, op, token_src_index);
            return -1;
        }
        bcne = (Branch *)(output_queue + output_queue_length - sizeof(Branch));
        if (bcne->il_code == IL_BCNE) {
            /* existing cycle, increase count, leave speed */
            cycle = (Cycle *)(output_queue + bcne->offset - sizeof(Cycle));
            TIAMAT_DEBUG("repeat: existing cycle at offset %d, speed=%d, count=%d, multiplier=%d\n", bcne->offset, cycle->speed, cycle->count, multiplier);
            TIAMAT_ASSERT(cycle == (Cycle *)(parse_tree[cycle_sp->parse_tree_offset - 2] + output_queue)); // sanity check
            if (cycle->count > 127 / multiplier) {
                error(ERROR_NUMBER_OUT_OF_RANGE, op, token_src_index); // count is an int8_t
                return -1;
            }
            cycle->count = cycle->count * multiplier;
        } else {
            /* create a new cycle with one event: [evt n] becomes [CYCLE evt BCNE] */
            if (reserve(sizeof(Cycle) + sizeof(Branch) - 1)) return -1;
            evt = output_queue[--output_queue_length];
            TIAMAT_ASSERT(parse_tree[cycle_sp->parse_tree_offset - 2] == output_queue_length); // sanity check
            cycle = (Cycle *)(output_queue + output_queue_length);
            cycle->il_code = IL_CYCLE;
            cycle->speed = SPEED_1;
            cycle->count = multiplier;
            cycle->skip = 0;
            output_queue_length += sizeof(Cycle);
            cycle_start = output_queue + output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (Branch *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = (offset_t)(cycle_start - output_queue);
            output_queue_length += sizeof(Branch);
        }
        // subtract the instruction count for the repeat operator
        cycle_sp->instruction_count -= 1;
        unmark_last_source_event();
        // add the number of events that will be repeated
        cycle_sp->cycle_weight += multiplier - 2;
        // pop the multiplier from the parse tree (it's been folded into the cycle)
        cycle_sp->parse_tree_offset -= 1; 
        return 1;
    }

    if (op == TOKEN_CODE_MULTIPLY) {
        /* multiply plays an event multiple times within the space of one note */
        multiplier = output_queue[--output_queue_length];
        TIAMAT_ASSERT(output_queue_length == parse_tree[cycle_sp->parse_tree_offset - 1]); // sanity check
        multiplier = multiplier & 0x0f; // KLUDGE: relative number event
        if (multiplier == 0) {
            error(ERROR_NUMBER_OUT_OF_RANGE, op, token_src_index);
            return -1;
        }
        bcne = (Branch *)(output_queue + output_queue_length - sizeof(Branch));
        if (bcne->il_code == IL_BCNE) {
            /* existing cycle, increase cycle speed and number of repetitions */
            cycle = (Cycle *)(output_queue + bcne->offset - sizeof(Cycle));
            TIAMAT_DEBUG("multiply: existing cycle at offset %d, speed=%d, count=%d, multiplier=%d\n", bcne->offset, cycle->speed, cycle->count, multiplier);
            TIAMAT_DEBUG("current cycle = %p, prior event offset = %d\n", (void *)cycle_sp->cycle, parse_tree[cycle_sp->parse_tree_offset - 2]);
            TIAMAT_ASSERT((uint8_t *)cycle == parse_tree[cycle_sp->parse_tree_offset - 2] + output_queue); // sanity check
            cycle->speed = cycle_speed_mul(cycle->speed, multiplier);
            if (cycle->count > 127 / multiplier) {
                error(ERROR_NUMBER_OUT_OF_RANGE, op, token_src_index); // count is an int8_t
                return -1;
            }
            cycle->count = cycle->count * multiplier;
        } else {
            /* create a new cycle with one event: [evt n] becomes [CYCLE evt BCNE] */
            if (reserve(sizeof(Cycle) + sizeof(Branch) - 1)) return -1;
            evt = output_queue[--output_queue_length];
            TIAMAT_ASSERT(parse_tree[cycle_sp->parse_tree_offset - 2] == output_queue_length);
            cycle = (Cycle *)(output_queue + output_queue_length);
            cycle->il_code = IL_CYCLE;
            cycle->speed = ((speed_t)multiplier << 8); // BUGBUG: more efficient way?
            cycle->count = multiplier;
            cycle->skip = 0;
            output_queue_length += sizeof(Cycle);
            cycle_start = output_queue + output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (Branch *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = (offset_t)(cycle_start - output_queue);
            output_queue_length += sizeof(Branch);
        }
        cycle_sp->instruction_count -= 1;
        unmark_last_source_event();
        cycle_sp->cycle_weight -= 1;
        // pop the multiplier from the parse tree (it's been folded into the cycle)
        cycle_sp->parse_tree_offset -= 1; 
        return 1;
    }

    if (op == TOKEN_CODE_SKIP) {
        /* skip halves the chance of playing an event or a rest */
        if (cycle_sp->cycle_weight == 0) {
            /* check that we aren't at the start of a cycle */
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;
        }
        prior = parse_tree[cycle_sp->parse_tree_offset - 1];
        evt = output_queue[prior];
        if (evt == IL_CYCLE) {
            /* existing cycle, increase skip count */
            cycle = (Cycle *)(output_queue + prior);
            cycle->skip = cycle->skip + 1;

        } else {
            /* create a new cycle with one event: [evt] becomes [CYCLE evt BCNE] */
            if (reserve(sizeof(Cycle) + sizeof(Branch))) return -1;
            output_queue_length--; // pop the prior event
            TIAMAT_ASSERT(parse_tree[cycle_sp->parse_tree_offset - 1] == output_queue_length); // sanity check
            cycle = (Cycle *)(output_queue + prior);
            cycle->il_code = IL_CYCLE;
            cycle->speed = SPEED_1;
            cycle->count = 1;
            cycle->skip = 1;
            output_queue_length += sizeof(Cycle);
            output_queue[output_queue_length++] = evt;
            bcne = (Branch *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = prior + sizeof(Cycle);
            output_queue_length += sizeof(Branch);
        }

        return 1;
    }

    if (op == TOKEN_CODE_CHANNEL) {
        /* channel assignment */
        // BUGBUG: if we are in the middle of a cycle, that is an error, we need to close that cycle out
        if (cycle_sp->instruction_count == 0) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;            
        } 
        // check if the prior token is a channel assignment
        prior = output_queue[output_queue_length-1]; 
        TIAMAT_ASSERT(parse_tree[cycle_sp->parse_tree_offset - 1] == output_queue_length - 1); // sanity check
        if (prior < ILT_CHANNEL_RANGE_START || prior >= ILT_CHANNEL_RANGE_END) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;
        }
        prior = prior - ILT_CHANNEL_RANGE_START; // below MAX_CHANNELS, checked when it was emitted
        if (output_queue_length == 1) {
            // pop the channel token if it's the only thing on the stack, since it won't be consumed by an event
            output_queue_length = 0; 
            if (prior != 0) {
                // if channel 0 is empty, we should reset the compile index
                channel_compile_index[0] = -1;
            }
        } else if (channel_compile_index[prior] != -1) {
            // cannot assign to a channel that already has a compile index, since that would overwrite the prior channel assignment
            // (e.g. "key=d4 ch0: c4": the setting already started ch0)
            error(ERROR_CHANNEL_USED_TWICE, op, token_src_index);
            return -1;
        } else {
            // otherwise overwrite the token with the channel assignment
            output_queue[output_queue_length-1] = IL_STOP;
        }
        /* mark compile index for this channel so we know where to patch in the playback buffer later */
        channel_compile_index[prior] = output_queue_length;
        /* the channel label is not a played event */
        unmark_last_source_event();
        /* mark the source position for this channel, just before the current token
           so advancing the playback cursor finds the channel's first event */
        channel_start_cursor[prior] = token_src_cursor;
        channel_start_cursor[prior].col -= 1;
        return 1;
    }


    if (op >= TOKEN_CODE_ASSIGN && op <= TOKEN_CODE_BEND_WIDE) {
        if (cycle_sp->instruction_count == 0) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;            
        } 
        // this should be legal or instruction count would have been 0
        prior = cycle_sp->parse_tree_offset;
        prior = prior - 1; // prior event
        // hack to make sure the last two operations are simple events
        if (parse_tree[prior - 1] != output_queue_length - 2) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;
        }
        /* simple note event, modify the constant value */
        cycle_sp->cycle_weight -= op == TOKEN_CODE_ASSIGN ? 2 : 1;
        // (an alternator counts branches, and an assignment still has its own)
        cycle_sp->instruction_count -= (op == TOKEN_CODE_ASSIGN && cycle_sp->last_branch == 0) ? 2 : 1;
        // assignments are not played, so both operands drop out of the source index
        unmark_last_source_event();
        if (op == TOKEN_CODE_ASSIGN) {
            unmark_last_source_event();
        }
        if (reserve(1)) return -1; // IL_OP goes in before the two operands
        parse_tree[prior] = output_queue_length - 2;
        output_queue[output_queue_length] = output_queue[output_queue_length-1];
        output_queue[output_queue_length-1] = output_queue[output_queue_length-2];
        output_queue[output_queue_length-2] = IL_OP | (op & 0xf); //  the low nibble of these tokens matches the IL op flags
        output_queue_length++;

        TIAMAT_DEBUG("apply operator  at offset %d, current_event_offset=%d, prior_event_offset=%d, speed=%d, count=%d, instruction_count=%d, cycle_weight=%d\n", output_queue_length, parse_tree[cycle_sp->parse_tree_offset - 1], parse_tree[cycle_sp->parse_tree_offset - 2], cycle->speed, cycle->count, cycle_sp->instruction_count, cycle_sp->cycle_weight);

        return 1;
    }
TIAMAT_DEBUG("apply_operator: unsupported operator %c at index %d%s\n", op, token_src_index, op == TOKEN_CODE_ASSIGN ? " (add/sub/assign)" : "");
    // error
    error(ERROR_UNSUPPORTED_OPERATOR, op, token_src_index);
    return -1;
}

static const uint8_t LOW_MASK[8] = {0xff, 0xfe, 0xfc, 0xf8, 0xf0, 0xe0, 0xc0, 0x80};

static void advance_playback_cursor(uint8_t i) {
    // find the next set bit in source index after the playback cursor for channel i,
    // scanning the rest of the cursor's row and then the following rows
    // static: cc65 is much faster with these out of the C stack, and this is not reentrant
    static Cursor *cursor;
    static const uint8_t *line;
    static uint8_t row;
    static uint8_t col;
    static uint8_t pos;
    static uint8_t bits;
    cursor = &channel_playback_cursor[i];
    row = cursor->row;
    col = cursor->col + 1;
    pos = col >> 3;
    line = source_index + SOURCE_ROW_OFFSET[row];
    bits = 0;
    if (pos < SOURCE_ROW_BYTES) {
        // mask off the bits below the cursor in the first byte
        bits = LOW_MASK[(uint8_t)(col & 7)];
        bits &= line[pos];
    }
    while (bits == 0) {
        if (++pos >= SOURCE_ROW_BYTES) {
            if (++row > source_last_row) return; // no more events, leave the cursor alone
            pos = 0;
            line += SOURCE_ROW_BYTES;
        }
        bits = line[pos];
    }
    col = pos << 3;
    while ((bits & 1) == 0) {
        bits >>= 1;
        ++col;
    }
    cursor->row = row;
    cursor->col = col;
}

int8_t compile_token(void) {
    Cycle *cycle;
    uint8_t pre;
    uint8_t lastp;
    token_code_t last_token;

    if (read_token() == 0) {
        /* after all tokens processed, apply remaining operators */
        while (operator_sp > 0) {
            uint8_t op = operator_stack[--operator_sp];
            if (apply_operator(op) < 0) {
                return -1; // error
            } 
        }
        if (reserve(1)) return -1;
        output_queue[output_queue_length++] = IL_STOP;
        compile_complete = 1;
        return 0; // end of input
    }

TIAMAT_DEBUG("token=%s, token_src_index=%d, output_queue_length=%d, operator_sp=%d, cycle_sp=%d\n", token, token_src_index, output_queue_length, operator_sp, (int)(cycle_sp - parse_stack));
    // parse the token into a canonical 8-bit token code
    token_code = parse_token();
    if (error_code) {
        return -1;
    }

    if (token_code == TOKEN_CODE_CLOSE_ALTER || token_code == TOKEN_CODE_CLOSE_CYCLE) {
        uint8_t open_token = (token_code == TOKEN_CODE_CLOSE_ALTER) ? TOKEN_CODE_OPEN_ALTER : TOKEN_CODE_OPEN_CYCLE;
        last_token = 0;
        while (operator_sp > 0) {
            last_token = operator_stack[--operator_sp];
            if (last_token == open_token) break;
            if (apply_operator(last_token) < 0) {
                return -1;
            }
        }
        if (last_token != open_token) {
            error(ERROR_UNMATCHED_CLOSE, token_code, token_src_index);
            return -1;
        }
        if (cycle_sp < parse_stack) return -1; // error
        // the closing BCNE, and for an alternator the BCNE back to its alter
        if (reserve(token_code == TOKEN_CODE_CLOSE_ALTER ? 2 * sizeof(Branch) : sizeof(Branch))) return -1;
        cycle = cycle_sp->cycle;
        if (token_code == TOKEN_CODE_CLOSE_ALTER) {
            cycle->speed = SPEED_1;
            cycle->count = 1;
            patch_last_branch();
            ((Alter *)(cycle + 1))->modulus = cycle_sp->instruction_count;
            ((Branch *)(output_queue + output_queue_length))->il_code = IL_BCNE;
            ((Branch *)(output_queue + output_queue_length))->offset = (offset_t)((uint8_t *)cycle + sizeof(Cycle) + sizeof(Alter) - output_queue);
            output_queue_length += sizeof(Branch);
        } else {
            cycle->speed = ((speed_t)(cycle_sp->cycle_weight << 8));
            cycle->count = cycle_sp->instruction_count;
        }
        ((Branch *)(output_queue + output_queue_length))->il_code = IL_BCNE;
        ((Branch *)(output_queue + output_queue_length))->offset = (offset_t)((uint8_t *)cycle + sizeof(Cycle) - output_queue);
        output_queue_length += sizeof(Branch);
        // pop the cycle stack
        cycle_sp--;
        cycle_sp->cycle_weight += 1;
        cycle_sp->instruction_count += 1;
        TIAMAT_DEBUG("closed cycle at offset %d, current_event_offset=%d, prior_event_offset=%d, speed=%d, count=%d, instruction_count=%d, cycle_weight=%d\n", output_queue_length, parse_tree[cycle_sp->parse_tree_offset - 1], parse_tree[cycle_sp->parse_tree_offset - 2], cycle->speed, cycle->count, cycle_sp->instruction_count, cycle_sp->cycle_weight);
        return 1;
    }

    TIAMAT_DEBUG("APPLY token=%s, token_src_index=%d, output_queue_length=%d, operator_sp=%d, cycle_sp=%d\n", token, token_src_index, output_queue_length, operator_sp, (int)(cycle_sp - parse_stack));

    if (token_code >= TOKEN_CODE_OPERATOR_RANGE_START && token_code < TOKEN_CODE_OPERATOR_RANGE_END) {
    TIAMAT_DEBUG("op check, parse_tree_offset=%d\n", cycle_sp->parse_tree_offset);
        pre = precedence_of(token_code);
        while (operator_sp > 0) {
            last_token = operator_stack[operator_sp-1];
            if (last_token >= TOKEN_CODE_OPERATOR_RANGE_END) break;
            lastp = precedence_of(last_token);
            if (lastp >= pre) {
                --operator_sp;
                if (apply_operator(last_token) < 0) {
                   return -1;
                }
            } else break;
        }
        if (token_code != TOKEN_CODE_WHITESPACE) {
            if (operator_sp >= OPERATOR_STACK_SIZE) {
                error(ERROR_OPERATOR_STACK_OVERFLOW, 0, token_src_index);
                return -1;
            }
            operator_stack[operator_sp++] = token_code;
        }
        return 1;
    }

    // ch0 to ch4 parse on every platform, but only MAX_CHANNELS of them exist, as a label
    // ("ch2:") or as a note (the note playing on "ch2")
    if (token_code >= ILT_CHANNEL_RANGE_START && token_code < ILT_CHANNEL_RANGE_END
            && token_code - ILT_CHANNEL_RANGE_START >= MAX_CHANNELS) {
        error(ERROR_CHANNEL_ASSIGNMENT_OUT_OF_BOUNDS, token_code, token_src_index);
        return -1;
    }

    // apply unary operators here
    while (operator_sp > 0) {
    TIAMAT_DEBUG("unary check, parse_tree_offset=%d\n", cycle_sp->parse_tree_offset);
 
        last_token = operator_stack[operator_sp-1];
        // KLUDGE: is this right?
        if (last_token == TOKEN_CODE_SKIP || last_token == TOKEN_CODE_CHANNEL) {
            --operator_sp;
            if (apply_operator(last_token) < 0) {
                return -1;
            }
        } else break;
    }

    // from here on there *will* be an event emitted
    // so check if we are computing an event chain
    if (operator_sp > 0 && operator_stack[operator_sp-1] == TOKEN_CODE_OPEN_ALTER) {
    TIAMAT_DEBUG("dbcne check, parse_tree_offset=%d\n", cycle_sp->parse_tree_offset);
        if (reserve(sizeof(DBranch))) return -1;
        patch_last_branch();
        cycle_sp->last_branch = (DBranch *)(output_queue + output_queue_length);
        cycle_sp->last_branch->il_code = IL_DBCNE;
        cycle_sp->last_branch->offset = 0;
        cycle_sp->last_branch->next_source_pos = token_src_cursor;
        output_queue_length += sizeof(DBranch);
    }

    if (token_code == TOKEN_CODE_OPEN_ALTER || token_code == TOKEN_CODE_OPEN_CHOOSE) {
            TIAMAT_DEBUG("open alter, parse_tree_offset=%d\n", cycle_sp->parse_tree_offset);

        // will open an event here, so push a new cycle onto the stack
        if (cycle_sp->parse_tree_offset >= PARSE_TREE_SIZE) {
            error(ERROR_PARSE_TREE_OVERFLOW, 0, token_src_index);
            return -1;
        }
        parse_tree[cycle_sp->parse_tree_offset++] = output_queue_length;
        cycle_sp++;
        if (cycle_sp >= parse_stack + PARSE_STACK_SIZE) {
            error(ERROR_CYCLE_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        cycle_sp->instruction_count = 0;
        cycle_sp->cycle_weight = 0;
        cycle_sp->cycle = (Cycle *)(output_queue + output_queue_length);
        cycle_sp->last_branch = 0;
        cycle_sp->parse_tree_offset = (cycle_sp - 1)->parse_tree_offset;
        if (reserve(sizeof(Cycle) + sizeof(Alter))) return -1;
        output_queue[output_queue_length++] = IL_CYCLE;
        // BUGBUG: better way to allocate?
        output_queue[output_queue_length++] = 0; // speed_t lo 
        output_queue[output_queue_length++] = 0; // speed_t hi
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = IL_ALTER;
        output_queue[output_queue_length++] = 0;
        // push index -1 if we are in a <?
        output_queue[output_queue_length++] = token_code == TOKEN_CODE_OPEN_ALTER ? 0 : -1; 
        if (cycle_sp->parse_tree_offset >= PARSE_TREE_SIZE) {
            error(ERROR_PARSE_TREE_OVERFLOW, 0, token_src_index);
            return -1;
        }
        parse_tree[cycle_sp->parse_tree_offset++] = output_queue_length;
        if (operator_sp >= OPERATOR_STACK_SIZE) {
            error(ERROR_OPERATOR_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        // push an open alter
        operator_stack[operator_sp++] = TOKEN_CODE_OPEN_ALTER;
        return 1;
    }

    if (token_code == TOKEN_CODE_OPEN_CYCLE) {
        TIAMAT_DEBUG("open cycle, parse_tree_offset=%d\n", cycle_sp->parse_tree_offset);
        if (cycle_sp->parse_tree_offset >= PARSE_TREE_SIZE) {
            error(ERROR_PARSE_TREE_OVERFLOW, 0, token_src_index);
            return -1;
        }
        parse_tree[cycle_sp->parse_tree_offset++] = output_queue_length;
        cycle_sp++;
        if (cycle_sp >= parse_stack + PARSE_STACK_SIZE) {
            error(ERROR_CYCLE_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        cycle_sp->instruction_count = 0;
        cycle_sp->cycle_weight = 0;
        cycle_sp->cycle = (Cycle *)(output_queue + output_queue_length);
        cycle_sp->last_branch = 0;
        cycle_sp->parse_tree_offset = (cycle_sp - 1)->parse_tree_offset;
        // emit event
        if (reserve(sizeof(Cycle))) return -1;
        output_queue[output_queue_length++] = IL_CYCLE;
        // BUGBUG: better way to allocate?
        output_queue[output_queue_length++] = 0; // speed_t lo
        output_queue[output_queue_length++] = 0; // speed_t hi
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        if (cycle_sp->parse_tree_offset >= PARSE_TREE_SIZE) {
            error(ERROR_PARSE_TREE_OVERFLOW, 0, token_src_index);
            return -1;
        }
        parse_tree[cycle_sp->parse_tree_offset++] = output_queue_length;
        if (operator_sp >= OPERATOR_STACK_SIZE) {
            error(ERROR_OPERATOR_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        operator_stack[operator_sp++] = token_code;
        return 1;
    }

    /* at this point we should have a normal event token */
    cycle_sp->instruction_count += 1;
    cycle_sp->cycle_weight += 1;
    TIAMAT_DEBUG("event at offset %d\n",cycle_sp->parse_tree_offset);
    /* mark the source index bit for this event */
    mark_source_event(token_src_cursor.row, token_src_cursor.col);
    if (cycle_sp->parse_tree_offset >= PARSE_TREE_SIZE) {
        error(ERROR_PARSE_TREE_OVERFLOW, 0, token_src_index);
        return -1;
    }
    if (reserve(1)) return -1;
    parse_tree[cycle_sp->parse_tree_offset++] = output_queue_length;
    output_queue[output_queue_length++] = token_code;
    return 1;

}

CycleActivation cycle_activations[ACTIVATION_STACK_SIZE];

void swap_code_buffers(void) {
    static uint8_t i;
    uint8_t *temp;
    if (!compile_complete) {
        return; // a program that failed to compile has no end, keep the last one
    }
    compile_complete = 0;
    // swap output and playback buffers
    temp = output_queue;
    output_queue = playback_buffer;
    playback_buffer = temp;
    for (i = 0; i < MAX_CHANNELS; i++) {
        channel_playback_start[i] = channel_compile_index[i];
        channel_playback_start_cursor[i].row = channel_start_cursor[i].row;
        channel_playback_start_cursor[i].col = channel_start_cursor[i].col;
    }
    // a new program starts without the last one's volume, bend or envelope
    reset_controls();
    for (i = 0; i < MAX_CHANNELS; i++) {
        channel_env[i] = ENV_DEFAULT;
    }
}

void reset_playback_state(void) {
    // start engine
    // kept simple for cc65: no struct copies or index multiplies, the frame
    // pointer steps through each channel's slice of the activation stack.
    // static: cc65 is much faster with these out of the C stack, and this is not reentrant
    static uint8_t i;
    static int16_t start;
    static uint8_t *queue;
    static CycleActivation *frame;
    frame = cycle_activations;
    for (i = 0; i < MAX_CHANNELS; i++) {
        start = channel_playback_start[i];
        queue = start >= 0 ? playback_buffer + start : NULL;
        channel_playback_queue[i] = queue;
        channel_playback_index[i] = queue;
        if (queue == NULL) {
            // a channel with no program rests, rather than holding the last program's note
            channel_note[i] = 0;
        }
        ENVELOPE_CUT(i);
        channel_playback_cursor[i].row = channel_playback_start_cursor[i].row;
        channel_playback_cursor[i].col = channel_playback_start_cursor[i].col;
        frame->speed = SPEED_1;
        frame->count = -1;
        frame->skip = 0;
        frame->outer_volume = SETTINGS_UNSCOPED;
        channel_cycle_frame[i] = frame;
        channel_timer[i] = 0;
        frame += ACTIVATION_STACK_SIZE / MAX_CHANNELS;
    }
    global_tempo_step = TEMPO_DEFAULT * TEMPO_CLOCK_STEP; // == BASE_CYCLE_FRACTION
    global_clock = -BASE_CYCLE_FRACTION; // so first update increments to 0
}


// The current 0..31 reading of a control, INPUT_CENTER if it is not set
static uint8_t control_value(uint8_t source) {
    if (source == 0) {
        return INPUT_CENTER;
    }
    if (source == ILT_INPUT_0 || source == ILT_INPUT_1) {
        return global_inputs[(uint8_t)(source - ILT_INPUT_0)];
    }
    return (source & ILT_RELATIVE_NOTE_RANGE_MASK) << 1;
}

/* BUGBUG: cc65 does not inline this */
static uint8_t eval_var(uint8_t channel, uint8_t event) {
    if (event == ILT_RAND_NOTE) {
        event = randbyte() % ILT_NOTE_RANGE_END;
    } else if (event == ILT_LAST_NOTE) {
        // copy last note
        event = channel_last_note[channel];
    } else if (event == ILT_ENV) {
        event = channel_env[channel];
    } else if (event == ILT_KEY) {
        event = channel_key[channel];
    } else if (event == ILT_SCALE) {
        event = channel_scale[channel];
    } else if (event == ILT_TUNING) {
        event = channel_tuning[channel];
    } else if (event == ILT_INPUT_0) {
        event = global_inputs[0];
    } else if (event == ILT_INPUT_1) {
        event = global_inputs[1];
    } else if (event == ILT_VOLUME) {
        event = channel_volume[channel];
    } else if (event == ILT_BEND) {
        event = control_value(channel_bend_setting[channel]) >> 1;
    } else if (event == ILT_FREQ) {
        event = control_value(channel_freq_setting[channel]) >> 1;
    } else if (event >= ILT_CHANNEL_RANGE_START) {
        // channel sample
        uint8_t ch = event - ILT_CHANNEL_RANGE_START;
        event = channel_note[ch];
    } 
    return event;
}

/* BUGBUG: cc65 does not inline this */
static uint8_t relative_note_pitch(uint8_t channel, uint8_t event) {
    uint8_t modulus;
    if (event >= ILT_RELATIVE_NOTE_RANGE_START && event < ILT_RELATIVE_NOTE_RANGE_END) {
        event = event & ILT_RELATIVE_NOTE_RANGE_MASK;
        modulus = SCALE_MODULUS[channel_scale[channel]];
        if (modulus == 8) {
            event = event & 0x07;
        } else if (modulus == 7) {
            event = MOD_7[event];
        } else if (modulus == 12) {
            event =  MOD_12[event];
        } 
        event = SCALES[channel_scale[channel]][event];
        event = event + channel_key[channel];
    }
    return event;
}

// Timer increment per event is 0x78000 / speed (BASE_CPS * BASE_CYCLE_FRACTION * 256
// over a Q8.8 speed). 0x78000 == 1920 * 256, so for whole-number speeds (n << 8,
// which is what sequences, *n and their nesting produce) the increment is exactly
// 1920 / n. The 32-bit divide costs over half a frame on the 7800, so look those up.
#define SPEED_INCREMENT_SIZE 64
static const uint16_t SPEED_INCREMENT[SPEED_INCREMENT_SIZE] = {
       0, 1920,  960,  640,  480,  384,  320,  274,
     240,  213,  192,  174,  160,  147,  137,  128,
     120,  112,  106,  101,   96,   91,   87,   83,
      80,   76,   73,   71,   68,   66,   64,   61,
      60,   58,   56,   54,   53,   51,   50,   49,
      48,   46,   45,   44,   43,   42,   41,   40,
      40,   39,   38,   37,   36,   36,   35,   34,
      34,   33,   33,   32,   32,   31,   30,   30,
};

// Decay shift: the smallest shift that fits the note's last frame within the
// decay steps, (frames - 1 - ENV_ATTACK_TICKS) >> shift <= ENV_DECAY_TICKS.
// It depends only on the increment (frames * BASE_CYCLE_FRACTION), so compare
// against the increment where each shift stops fitting: no divide, no loop.
#define DECAY_LIMIT(shift) ((uint16_t)(ENV_ATTACK_TICKS + 1 + ((ENV_DECAY_TICKS + 1) << (shift))) * BASE_CYCLE_FRACTION)

static uint8_t decay_shift(uint16_t increment) {
    if (increment < DECAY_LIMIT(0)) return 0;
    if (increment < DECAY_LIMIT(1)) return 1;
    if (increment < DECAY_LIMIT(2)) return 2;
    if (increment < DECAY_LIMIT(3)) return 3;
    if (increment < DECAY_LIMIT(4)) return 4;
    return 5; // notes are capped at 255 frames' worth of decay
}

// Decay shift for whole-number speeds 0..3; speeds 4 and up give notes of at most
// 1920 / 4 = 480 = 15 frames, under DECAY_LIMIT(0), so their shift is 0.
#define DECAY_SHIFT_SIZE 4
static const uint8_t DECAY_SHIFT[DECAY_SHIFT_SIZE] = { 0, 3, 1, 1 };

// Extra decay shift for tempos below the default: the note lasts 8 / tempo times as
// long, so shift by at least log2(8 / tempo), rounded up. Indexed by tempo 0..7.
static const uint8_t TEMPO_DECAY_SHIFT[TEMPO_DEFAULT] = { 3, 3, 2, 2, 1, 1, 1, 1 };

// fractional speeds (from '/') fall back to the divide; cache the last one per
// channel since a pattern usually repeats the same speed
static speed_t last_div_speed[MAX_CHANNELS];
static uint16_t last_div_increment[MAX_CHANNELS];
static uint8_t last_div_shift[MAX_CHANNELS];

// returns the timer increment for one event at `speed` and sets the channel's
// decay shift to match
static uint16_t speed_increment(uint8_t channel, speed_t speed) {
    uint32_t increment;
    uint8_t whole;
    if ((uint8_t)speed == 0) {
        whole = speed >> 8;
        if (whole < SPEED_INCREMENT_SIZE) {
            channel_decay_shift[channel] = whole < DECAY_SHIFT_SIZE ? DECAY_SHIFT[whole] : 0;
            return SPEED_INCREMENT[whole];
        }
    }
    if (speed != last_div_speed[channel]) {
        // BUGBUG:  CC65 doesn't do this math correctly
        increment = 0x78000; //(BASE_CPS * BASE_CYCLE_FRACTION * 256);
        increment = increment / speed;
        last_div_speed[channel] = speed;
        last_div_increment[channel] = (uint16_t)increment;
        last_div_shift[channel] = decay_shift((uint16_t)increment);
    }
    channel_decay_shift[channel] = last_div_shift[channel];
    return last_div_increment[channel];
}

// The source of a bend or volume: a paddle stays live, anything else is read now
// as a number 0..15 (returned as a number event, so it is never 0).
static uint8_t control_source(uint8_t channel, uint8_t event) {
    if (event == ILT_INPUT_0 || event == ILT_INPUT_1) {
        return event;
    }
    return ILT_RELATIVE_NOTE_RANGE_START | (eval_var(channel, event) & ILT_RELATIVE_NOTE_RANGE_MASK);
}

void update_controls(void) {
    // static: cc65 is much faster with these out of the C stack, and this is not reentrant
    static uint8_t i;
    static uint8_t source;
    static int8_t bend;
    for (i = 0; i < MAX_CHANNELS; i++) {
        source = channel_volume_setting[i];
        channel_volume[i] = source == 0 ? VOLUME_MAX : control_value(source) >> 1;
        source = channel_bend_source[i];
        if (source != 0) {
            // the note's own bend
            bend = control_value(source & 0x7f) - INPUT_CENTER;
            if (source & BEND_SOURCE_WIDE) {
                bend = bend * BEND_WIDE_FACTOR;
            }
        } else {
            bend = 0;
            source = channel_freq_setting[i];
            if (source != 0) {
                bend = control_value(source) - INPUT_CENTER;
                bend = bend * BEND_WIDE_FACTOR;
            }
            source = channel_bend_setting[i];
            if (source != 0) {
                bend += control_value(source) - INPUT_CENTER;
            }
        }
        channel_bend[i] = bend;
    }
}

int8_t update_channels(void) {
    // static: cc65 is much faster with these out of the C stack, and this is not reentrant
    static uint8_t event;
    static uint8_t prior_event;
    static uint8_t event_type;
    static uint8_t event_flags;
    static uint8_t key;
    static uint8_t bend_source;
    static uint32_t time_increment;
    static speed_t speed;
    static CycleActivation *frame;
    static CycleActivation *next;
    static offset_t cycle_start;
    static uint8_t playing_channels;
    static uint8_t i;
    static uint16_t delta; // BUGBUG: remove
    static uint8_t modulus;
    static uint8_t *index_ptr;
    playing_channels = MAX_CHANNELS;
    global_clock += global_tempo_step;
    for (i = 0; i < MAX_CHANNELS; i++) {
        if (channel_playback_queue[i] == NULL) {
            playing_channels--;
            continue;
        }
        delta = global_clock - channel_timer[i];
        if (delta >= 0x8000) {
            continue; // not time to update this channel yet
        }
        // set last note
        if (channel_note[i] != 0) {
            channel_last_note[i] = channel_note[i];
        }
        // time to read next event
        frame = channel_cycle_frame[i];
        event_flags = prior_event = bend_source = 0;
        while (1) {
            event = *(channel_playback_index[i]++);
            if (event < 0x80) {
                if (event_flags == 0) {
                    event = eval_var(i, event);
                    break;
                }
                switch (event_flags) {
                    case ILF_ADD_OCTAVE:
                    case ILF_SUB_OCTAVE:
                    case ILF_SET_OCTAVE:
                    case ILF_ADD:
                    case ILF_SUB:
                    case ILF_ADD_MOD:
                    case ILF_SUB_MOD:
                        // scale arithmetic, done on pitch intervals relative to the key
                        key = MOD_12[(uint8_t)(channel_key[i] - 1)];
                        prior_event = eval_var(i, prior_event);
                        prior_event = pitch_interval_from_event(prior_event, channel_scale[i], key);
                        event = eval_var(i, event);
                        event = pitch_interval_from_event(event, channel_scale[i], key);
                        switch (event_flags) {
                            case ILF_ADD_OCTAVE:
                                event = scale_add_octave(prior_event, event);
                                break;
                            case ILF_SUB_OCTAVE:
                                event = scale_sub_octave(prior_event, event);
                                break;
                            case ILF_SET_OCTAVE:
                                event = scale_set_octave(prior_event, event);
                                break;
                            case ILF_ADD_MOD:
                                event = scale_add_mod(prior_event, event, channel_scale[i]);
                                break;
                            case ILF_SUB_MOD:
                                event = scale_sub_mod(prior_event, event, channel_scale[i]);
                                break;
                            default: // ILF_ADD and ILF_SUB
                                if (((event | prior_event) & 0xe0) == 0) {
                                    // if both events are relative notes, set the key octave
                                    prior_event = prior_event | ((DIV_12[(uint8_t)(channel_key[i] - 1)] + 1) << 5);
                                }
                                if (event_flags == ILF_ADD) {
                                    event = scale_add(prior_event, event, channel_scale[i]);
                                } else {
                                    event = scale_sub(prior_event, event, channel_scale[i]);
                                }
                                break;
                        }
                        event = event_from_pitch_interval(event, channel_scale[i], key);
                        break;
                    case ILF_ADD_SEMI:
                        prior_event = eval_var(i, prior_event);
                        event = event & ILT_RELATIVE_NOTE_RANGE_MASK;
                        event = prior_event + event;
                        if (event >= ILT_NOTE_RANGE_END) {
                            event = ILT_NOTE_RANGE_END - 1;
                        }
                        break;
                    case ILF_SUB_SEMI:
                        prior_event = eval_var(i, prior_event);
                        event = event & ILT_RELATIVE_NOTE_RANGE_MASK;
                        event = prior_event - event;
                        if (event >= ILT_NOTE_RANGE_END) {
                            event = ILT_NOTE_RANGE_END - 1;
                        }
                        break;
                    case ILF_BEND:
                    case ILF_BEND_WIDE:
                        // play the base note, update_controls bends it every frame
                        bend_source = control_source(i, event);
                        if (event_flags == ILF_BEND_WIDE) {
                            bend_source |= BEND_SOURCE_WIDE;
                        }
                        event = eval_var(i, prior_event);
                        break;
                    case ILF_SET:
                        if (frame->count == 0 && frame->outer_volume == SETTINGS_UNSCOPED) {
                            frame->count = -1; // an alternator's choice, don't run on into the next one
                        }
                        if (prior_event == ILT_VOLUME) {
                            channel_volume_setting[i] = control_source(i, event);
                            event_flags = 0;
                            continue;
                        }
                        if (prior_event == ILT_BEND) {
                            channel_bend_setting[i] = control_source(i, event);
                            event_flags = 0;
                            continue;
                        }
                        if (prior_event == ILT_FREQ) {
                            channel_freq_setting[i] = control_source(i, event);
                            event_flags = 0;
                            continue;
                        }
                        event = eval_var(i, event);
                        if (event >= ILT_RELATIVE_NOTE_RANGE_START && event < ILT_RELATIVE_NOTE_RANGE_END) {
                            event = event & ILT_RELATIVE_NOTE_RANGE_MASK;
                        }
                        switch (prior_event) {
                            case ILT_LAST_NOTE:
                                channel_last_note[i] = event;
                                break;
                            case ILT_ENV:
                                channel_env[i] = event;
                                break;
                            case ILT_KEY:
                                channel_key[i] = event;
                                break;
                            case ILT_SCALE:
                                channel_scale[i] = event;
                                break;
                            case ILT_TUNING:
                                channel_tuning[i] = event;
                                break;
                            case ILT_TEMPO:
                                // global, so both channels stay in step; 0 is the slowest, 1
                                event &= ILT_RELATIVE_NOTE_RANGE_MASK;
                                global_tempo_step = (event == 0 ? 1 : event) * TEMPO_CLOCK_STEP;
                                break;
                            default:
                                break;
                        }
                        event_flags = 0;
                        prior_event = event;
                        continue;
                    default:
                        // operation, extract flags from operator
                        event_flags = event_flags & 0x0f;
                        prior_event = event;
                        continue;
                }
                event_flags = 0;
                break; /* push event */
            }
            event_flags = event & 0x0f;
            event_type = event & 0xf0;
            if (event_type == IL_CYCLE) {
                // push new cycle frame
                next = frame + 1;
                speed = (speed_t)IL_READ16(channel_playback_index[i]);
                channel_playback_index[i] += sizeof(speed_t);
                next->count = *(channel_playback_index[i]++);
                next->skip = *(channel_playback_index[i]++);
                next->skip += frame->skip;
                // compose parent speed with branch speed: (parent * speed) >> 8 in Q8.8.
                // The 32-bit multiply is slow on the 7800; whole-number speeds (low
                // byte 0) give exactly the same result from an 8x8 multiply.
                if (frame->speed == SPEED_1) {
                    next->speed = speed;
                } else if (speed == SPEED_1) {
                    next->speed = frame->speed;
                } else if ((uint8_t)frame->speed == 0 && (uint8_t)speed == 0) {
                    next->speed = (speed_t)((uint8_t)(frame->speed >> 8) * (uint8_t)(speed >> 8)) << 8;
                } else {
                    time_increment = frame->speed;
                    time_increment *= speed;
                    next->speed = time_increment >> 8;
                }
                next->source_pos = channel_playback_cursor[i];
                if (*channel_playback_index[i] == IL_ALTER) {
                    next->outer_volume = SETTINGS_UNSCOPED; // the cycle around an alternator
                } else {
                    next->outer_volume = channel_volume_setting[i];
                    next->outer_bend = channel_bend_setting[i];
                    next->outer_freq = channel_freq_setting[i];
                }
                frame = next;

            } else if (event_type == IL_OP) {
                event_flags = event;

            } else if (event_type == IL_ALTER) {
                // push new cycle frame
                modulus = *(channel_playback_index[i]++);
                index_ptr = channel_playback_index[i]++; // branch index pointer for deterministic alternation
                if (*index_ptr == modulus) {
                    *index_ptr = 0;
                }
                next = frame + 1;
                next->speed = frame->speed; // inherit parent speed
                if (*index_ptr == 0xff) {
                    // random switch, pick a random branch
                    next->count = mod(randbyte(), modulus);
                } else {
                    // the index wraps to 0 above, so it is already below modulus
                    next->count = (*index_ptr)++;
                }
                next->skip = frame->skip;
                next->source_pos = channel_playback_cursor[i];
                next->outer_volume = SETTINGS_UNSCOPED;
                frame = next;

            } else if (event_type == IL_BCNE) {
                // if count > 0, jump to the cycle start offset
                cycle_start = IL_READ16(channel_playback_index[i]);
                if (frame->count <= 0) {
                    // pop stack and continue
                    if (frame->outer_volume != SETTINGS_UNSCOPED) {
                        channel_volume_setting[i] = frame->outer_volume;
                        channel_bend_setting[i] = frame->outer_bend;
                        channel_freq_setting[i] = frame->outer_freq;
                    }
                    frame = frame - 1;
                    frame->count--;
                    // go to next event after the branch
                    channel_playback_index[i] += sizeof(offset_t);
                } else {
                    // jump back to cycle start
                    channel_playback_index[i] = playback_buffer + cycle_start;
                    // reset cursor to where it was at frame start
                    channel_playback_cursor[i] = frame->source_pos;
                }

            } else if (event_type == IL_DBCNE) {
                cycle_start = IL_READ16(channel_playback_index[i]);
                channel_playback_index[i] += sizeof(offset_t);
                if (frame->count != 0) {
                    // consume one event and skip ahead
                    frame->count--;
                    channel_playback_cursor[i].row = (*channel_playback_index[i]++);
                    channel_playback_cursor[i].col = (*channel_playback_index[i]);
                    channel_playback_index[i] = playback_buffer + cycle_start;
                } else {
                    // go to next event after the branch
                    channel_playback_index[i] += sizeof(offset_t);
                }

            } else if (event == IL_STOP) {
                // end of playback, stop this channel
                channel_playback_queue[i] = NULL;
                playing_channels--;
                event = 0;
                break;

            }
            channel_cycle_frame[i] = frame;
        }
        if (channel_playback_queue[i] == NULL) {
            // stopped: go silent; no timer, cursor or count to advance
            channel_note[i] = 0;
            channel_ticks[i] = 0;
            channel_bend_source[i] = 0;
            ENVELOPE_CUT(i);
            continue;
        }
        // transpose 
        if (event != 0 && !should_play_event(frame->skip)) {
            event = 0;
        } else {
            // convert relative pitch
            event = relative_note_pitch(i, event);
        }

        // normal event
        channel_note[i] = event;
        channel_ticks[i] = 0;
        channel_bend_source[i] = bend_source;
        speed = frame->speed;
        time_increment = speed_increment(i, speed); // also sets channel_decay_shift[i]
        if (global_tempo_step < TEMPO_DEFAULT * TEMPO_CLOCK_STEP) {
            // a slow tempo makes the note last longer than its increment says
            channel_decay_shift[i] += TEMPO_DECAY_SHIFT[global_tempo_step / TEMPO_CLOCK_STEP];
            if (channel_decay_shift[i] > ENV_MAX_SHIFT) {
                channel_decay_shift[i] = ENV_MAX_SHIFT;
            }
        }
#if ENVELOPE_PRESETS
        if (event == 0) {
            envelope_rest(i);
        } else if (event < ILT_SAMPLE_RANGE_START) {
            envelope_note(i, event);
        } else {
            envelope_cut(i); // drums play their own levels
        }
#else
        if (channel_env[i] == ENV_LEGACY_SUSTAIN) {
            channel_decay_shift[i] = ENV_LEGACY_SUSTAIN_SHIFT;
        }
#endif
        channel_timer[i] += time_increment;
        advance_playback_cursor(i);
        TIAMAT_DEBUG("channel %d: event=%d, speed=%d, time_increment=%d, timer=%d, global_clock=%d\n", i, event, speed, time_increment, channel_timer[i], global_clock);
        // TODO: check if still wrapped (need to skip next event)?
        frame->count--;
    }

    return playing_channels;
}
