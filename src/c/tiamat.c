/*
 * Portable C port of `tokenize` and `compile` from scripts/compile_tiamat.py
 * - tokenize reads from a `uint8_t *src` buffer
 * - compile_tokens consumes the token array and writes a byte stream to `out`
 *
 * Notes:
 * - Uses fixed-size buffers for simplicity and portability to ARM GCC.
 * - IL events are encoded as: 1 byte IL code, then N 32-bit little-endian params.
 */

#include "tiamat.h"

const uint8_t *token_src;
int token_src_index;
int token_src_next_line_index;
int token_src_line_length;
uint8_t *output_queue;
uint8_t *playback_buffer;
// BUGBUG: offset_t
int output_queue_length;
// BUGBUG: offset_t
int output_queue_capacity;
char token[MAX_TOKEN_LEN];

uint8_t error_code;
uint8_t error_op;
int     error_index;

int channel_compile_index[MAX_CHANNELS];

uint8_t *channel_playback_queue[MAX_CHANNELS];
uint8_t *channel_playback_index[MAX_CHANNELS];
CycleFrame *channel_cycle_frame[MAX_CHANNELS];

uint8_t channel_note[MAX_CHANNELS];
uint8_t channel_key[MAX_CHANNELS];
uint8_t channel_scale[MAX_CHANNELS];
uint8_t channel_adsr[MAX_CHANNELS];
uint8_t channel_tuning[MAX_CHANNELS];
uint8_t channel_ticks[MAX_CHANNELS];
uint16_t channel_timer[MAX_CHANNELS];

uint8_t operator_stack[OPERATOR_STACK_SIZE];
int operator_sp;
uint8_t cycle_stack[CYCLE_STACK_SIZE];
int cycle_sp; 
uint8_t cycle_weight = 0;
uint8_t instruction_count = 0;

static const char *OPEN_CLOSE = "<>[]";
static const char *OPERATORS = ":=@!*+-?";
static const char *WHITESPACE = " \r\n\t";
static const char COMMENT_CHAR = ';';
static const char NEWLINE_TOKEN = '\n';

const uint8_t SCALES[5][12] = {
    {0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19}, // major
    {0, 2, 3, 5, 7, 8, 10, 12, 14, 15, 17, 19}, // minor
    {0, 2, 4, 6, 7, 9, 11, 13, 14, 16, 18, 19}, // dorian
    {0, 1, 3, 5, 7, 8, 10, 12, 13, 15, 17, 19}, // phrygian
    {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11}, // chromatic
};

typedef enum { ITEM_TOKEN = 0, ITEM_EVENT = 1 } ItemKind;

typedef struct __PACKED__ {
    uint8_t il_code;
    speed_t speed;
    int8_t count;
    uint8_t skip;
} Cycle;

typedef struct __PACKED__ {
    uint8_t il_code;
    uint8_t modulus; // 
    uint8_t index; // last branch index used by random alternation
} Alter;

typedef struct __PACKED__ {
    uint8_t il_code;
    offset_t offset; // jump offset within the compiled event stream
} DBCNE;

typedef struct __PACKED__ {
    uint8_t il_code;
    offset_t offset; // branch-back offset within the compiled event stream
} BCNE;


inline void error(uint8_t code, char op, int index) {
    error_code = code;
    error_op = op;
    error_index = index; // token index in the source stream
}

void init_context(const uint8_t *src, uint8_t *dst_r, uint8_t *dst_s, int queue_cap, int line_length) {
    token_src = src;
    output_queue = dst_r;
    playback_buffer = dst_s;  
    output_queue_capacity = queue_cap;
    token_src_line_length = line_length;
    channel_note[0] = 0;
    channel_note[1] = 0;
    channel_key[0] = ILT_KEY_DEFAULT;
    channel_key[1] = ILT_KEY_DEFAULT;
    channel_scale[0] = 0;
    channel_scale[1] = 0;
    channel_adsr[0] = 0;
    channel_adsr[1] = 0;
    channel_tuning[0] = 1;
    channel_tuning[1] = 1;
    memset(channel_playback_queue, 0, sizeof(channel_playback_queue));
}

void reset_compiler_state() {
    // BUGBUG: could be more efficient to do a single memset of all compiler vars, but this is more explicit
    error_code = 0;
    cycle_weight = 0;
    instruction_count = 0;
    operator_sp = 0;
    output_queue_length = 0;
    cycle_sp = 0;
    token_src_index = 0;
    token_src_next_line_index = token_src_line_length;
    // TODO: allow variable number of channels
    channel_compile_index[0] = 0;
    channel_compile_index[1] = -1;
}

static uint8_t instr(const char *s, uint8_t c) {
    while (*s) {
        if (*s == c) return 1;
        s++;
    }
    return 0;
}

/* Tokenize: returns length of token read */
int read_token() {
    char c;
    size_t tlen; 

    while (token_src_line_length > 0 && token_src_next_line_index <= token_src_index) {
        token_src_next_line_index += token_src_line_length;
    }

    if (token_src_index >= (REPL_BUFFER_SIZE - REPL_DISPLAY_COLS)) {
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
    }

    if (c == 0) {
        token[0] = 0;
        return 0; /* end of input */
    }

    /* open/close characters are standalone tokens */
    if (instr(OPEN_CLOSE, c)) {
        token[0] = c;
        token[1] = '\0';
        return 1;
    }

    if (instr(WHITESPACE, c)) {
        do {
            c = token_src[token_src_index++];
        } while (instr(WHITESPACE, c));
        --token_src_index; /* put back last read char */
        token[0] = ' ';
        token[1] = '\0';
        return 1;
    }

    if (instr(OPERATORS, c)) {
        token[0] = c;
        token[1] = '\0';
        return 1;
    }

    tlen = 0;
    while (c != 0 && !instr(OPEN_CLOSE, c) && !instr(WHITESPACE, c) && !instr(OPERATORS, c)) {
        if (tlen < MAX_TOKEN_LEN - 1) {
            token[tlen++] = c;
        }
        c = token_src[token_src_index++];
    }
    --token_src_index; // back up
    token[tlen] = '\0';
    return tlen;
}

static int precedence_of(char op) {
    switch (op) {
        case ' ': return 0;
        case ':': return 0;
        case '=': return 0;
        case '+': return 1;
        case '-': return 1;
        case '?': return 2;
        case '*': return 3;
        case '@': return 3;
        case '!': return 3;
    }
    return -1;
}

/* Helper to parse integer tokens (returns 0 on failure) */
uint8_t parse_token() {
    char c;
    int octave;
    uint8_t i;
    uint8_t v;
    c = token[0];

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
        }
        return v;
    }

    if (c == 'n' && token[1] == '\0') {
        return ILT_LAST_NOTE;
    } else if (c == 'a' && token[1] == 'd') {
        return ILT_ADSR;
    } else if (c == 'k' && token[1] == 'e') {
        return ILT_KEY;
    } else if (c == 't' && token[1] == 'u') {
        return ILT_TUNING;
    } else if (c == 's' && token[1] == 'c') {
        return ILT_SCALE;
    }

    if (token[0] == 'k' && token[1] == 'd') {
        return 84; // kick
    } else if (token[0] == 'h' && token[1] == 'h') {
        return 85; // hihat
    } else if (token[0] == 's' && token[1] == 'n') {
        return 86; // snare
    } else if (token[0] == 'c' && token[1] == 'r') {
        return 87; // crash
    } else if (token[0] == 'c' && token[1] == 'h' && token[2] >= '0' && token[2] <= '9') {
        v = token[2] - '0';
        if (v < MAX_CHANNELS) {
            return ILT_CHANNEL_RANGE_START + v; // channel sample
        }
    }

    if (c >= 'a' && c <= 'g') {
        switch (c) {
            case 'c': v = 1; break;
            case 'd': v = 3; break;
            case 'e': v = 5; break;
            case 'f': v = 6; break;
            case 'g': v = 8; break;
            case 'a': v = 10; break;
            case 'b': v = 12; break;
        }
        c = token[1];
        if (c == 's' || c == '#') {
            v += 1;   
            c = token[2];
        }
        octave = 4; // default octave
        if (c >= '0' && c <= '9') {
            octave = c - '0' - 1;
        }
        v += octave * 12;
        if (v < 1 || v > 84) {
            return 0; // out of range
        }
        return v;
    }

#ifndef __CC65__
        printf("UNRECOGNIZED TOKEN\n");
#endif

    return 0; // unrecognized token
}

static speed_t cycle_speed_div(speed_t speed, uint8_t divisor) {
    // Divide a cycle speed by a compile-time multiplier.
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

static int apply_operator(uint8_t op) {
    // BUGBUG: offset_t
    int cycle_start;
    uint8_t multiplier;
    uint8_t evt;
    Cycle *cycle;
    Alter *alter;
    BCNE *bcne;
    uint8_t prior;
    
    if (op == ' ') {
        return 0; /* no-op */
    }

    if (op == '@') {
        /* weight */
        /* TODO: needs to trickle up? */
        /* TODO: should this be a divide? */
        multiplier = output_queue[--output_queue_length];
        bcne = (BCNE *)(output_queue + output_queue_length - sizeof(BCNE));
        if (bcne->il_code == IL_BCNE) {
            cycle_start = bcne->offset;
            /* existing cycle, reduce cycle speed */
            cycle = (Cycle *)(output_queue + cycle_start - sizeof(Cycle));
            // BUGBUG: speed_t
            cycle->speed = cycle_speed_div(cycle->speed, multiplier);
        } else {
            /* create a new cycle with one event */
            evt = output_queue[--output_queue_length];
            cycle = (Cycle *)(output_queue + output_queue_length);
            cycle->il_code = IL_CYCLE;
            cycle->speed = cycle_speed_div(SPEED_1, multiplier);
            cycle->count = 1;
            cycle->skip = 0;
            output_queue_length += sizeof(Cycle);
            cycle_start = output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (BCNE *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = cycle_start;
            output_queue_length += sizeof(BCNE);
        }
        instruction_count -= 1;
        // add the total event weight
        cycle_weight += multiplier - 2;
        return 1;
    }

    if (op == '!') {
        /* repeat plays an event multiple times without increasing speed */
        multiplier = output_queue[--output_queue_length];
        bcne = (BCNE *)(output_queue + output_queue_length - sizeof(BCNE));
        if (bcne->il_code == IL_BCNE) {
            cycle_start = bcne->offset;
            /* existing cycle, increase count, leave speed */
            cycle = (Cycle *)(output_queue + cycle_start - sizeof(Cycle));
            cycle->count = cycle->count * multiplier;
        } else {
            /* create a new cycle with one event */
            evt = output_queue[--output_queue_length];
            cycle = (Cycle *)(output_queue + output_queue_length);
            cycle->il_code = IL_CYCLE;
            cycle->speed = SPEED_1; // BUGBUG: speed_t
            cycle->count = multiplier;
            cycle->skip = 0;
            output_queue_length += sizeof(Cycle);
            cycle_start = output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (BCNE *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = cycle_start;
            output_queue_length += sizeof(BCNE);
        }
        // subtract the instruction count for the repeat operator
        instruction_count -= 1;
        // add the number of events that will be repeated
        cycle_weight += multiplier - 2;
        return 1;
    }

    if (op == '*') {
        /* multiply plays an event multiple times within the space of one note */
        multiplier = output_queue[--output_queue_length];
        bcne = (BCNE *)(output_queue + output_queue_length - sizeof(BCNE));
        if (bcne->il_code == IL_BCNE) {
            cycle_start = bcne->offset;
            /* existing cycle, increase cycle speed and number of repetitions */
            cycle = (Cycle *)(output_queue + cycle_start - sizeof(Cycle));
            // BUGBUG: speed_t
            cycle->speed = cycle_speed_mul(cycle->speed, multiplier);
            cycle->count = cycle->count * multiplier;
        } else {
            /* create a new cycle with one event */
            evt = output_queue[--output_queue_length];
            cycle = (Cycle *)(output_queue + output_queue_length);
            cycle->il_code = IL_CYCLE;
            cycle->speed = ((speed_t)multiplier << 8); // BUGBUG: more efficient way?
            cycle->count = multiplier;
            cycle->skip = 0;
            output_queue_length += sizeof(Cycle);
            cycle_start = output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (BCNE *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = cycle_start;
            output_queue_length += sizeof(BCNE);
        }
        instruction_count -= 1;
        cycle_weight -= 1;

        return 1;
    }

    if (op == '?') {
        /* skip halves the chance of playing an event or a rest */
        if (cycle_weight == 0) {
            /* start of cycle, check if we are in a <? */
            if (operator_sp == 0 || operator_stack[operator_sp-1] != '<') {
                error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
                return -1;
            }
            // BUGBUG: offset_t
            cycle_start = cycle_stack[cycle_sp-1];
            alter = (Alter *)(output_queue + cycle_start + sizeof(Cycle));
            alter->index = -1; // mark the branch index as random selection
            return 1;

        }
        bcne = (BCNE *)(output_queue + output_queue_length - sizeof(BCNE));
        if (bcne->il_code == IL_BCNE) {
            cycle_start = bcne->offset;
            /* existing cycle, increase speed and number of repetitions */
            cycle = (Cycle *)(output_queue + cycle_start - sizeof(Cycle));
            cycle->skip = cycle->skip + 1;

        } else {
            /* create a new cycle with one event */
            evt = output_queue[--output_queue_length];
            cycle = (Cycle *)(output_queue + output_queue_length);
            cycle->il_code = IL_CYCLE;
            cycle->speed = SPEED_1; // BUGBUG: speed_t
            cycle->count = 1;
            cycle->skip = 1;
            cycle_start = output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (BCNE *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = cycle_start;
            output_queue_length += sizeof(BCNE);
        }
    }

    if (op == '=') {
        /* variable assignment */
        if (instruction_count == 0) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;            
        } 
        prior = output_queue[output_queue_length-1];
        if (prior < ILT_VAR_RANGE_START || prior > ILT_VAR_RANGE_END) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;
        }
        output_queue[output_queue_length-1] = IL_OP_SET;
        output_queue[output_queue_length++] = prior;
        cycle_weight -= 2;
        instruction_count -= 1;
        return 1;
    }

    if (op == ':') {
        /* channel assignment */
        if (instruction_count == 0) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;            
        } 
        // check if the prior token is a channel assignment
        prior = output_queue[output_queue_length-1]; 
        if (prior < ILT_CHANNEL_RANGE_START || prior > ILT_CHANNEL_RANGE_END) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;
        }
        prior = prior - ILT_CHANNEL_RANGE_START;
        if (output_queue_length == 1) {
            // pop the channel token if it's the only thing on the stack, since it won't be consumed by an event
            output_queue_length = 0; 
        } else {
            // otherwise overwrite the token with the channel assignment
            output_queue[output_queue_length-1] = IL_STOP;
        }
        /* mark compile index for this channel so we know where to patch in the playback buffer later */
        channel_compile_index[prior] = output_queue_length;
        return 1;
    }

    if (op == '+' || op == '-') {
        if (instruction_count == 0) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;            
        } 
        // this should be legal or instruction count would have been 0
        prior = output_queue[output_queue_length-1];
        if (prior > ILT_CHANNEL_RANGE_END) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;
        }
        /* simple note event, modify the constant value */
        output_queue[output_queue_length-1] = IL_OP | (op == '+' ? ILF_ADD : ILF_SUB);
        output_queue[output_queue_length++] = prior;
        cycle_weight -= 1;
        instruction_count -= 1;
        return 1;
    }

    // error
    error(ERROR_UNSUPPORTED_OPERATOR, op, token_src_index);
    return -1;
}


int compile_token() {
    offset_t cycle_start; // offset into the compiled event stream for the active cycle
    Cycle *cycle;
    Alter *alter;
    int lastp;
    offset_t last_branch_offset; // offset to the pending branch jump target

    if (read_token() == 0) {
        /* after all tokens processed, apply remaining operators */
        while (operator_sp > 0) {
            uint8_t op = operator_stack[--operator_sp];
            if (apply_operator(op) < 0) {
                return -1; // error
            } 
        }
        output_queue[output_queue_length++] = IL_STOP;
        return 0; // end of input
    }
    
    if (token[0] == NEWLINE_TOKEN && token[1] == '\0') {
        //fprintf(stderr, "newline\n");
        return 1;
    }

    //fprintf(stderr, "token '%s'\n", token);

    if ((token[0] == '>' || token[0] == ']') && token[1] == '\0') {
        uint8_t last_token = 0;
        uint8_t open_token = (token[0] == '>') ? '<' : '[';
        while (operator_sp > 0) {
            last_token = operator_stack[--operator_sp];
            if (last_token == open_token) break;
            if (apply_operator(last_token) < 0) {
                return -1;
            }
        }
        if (cycle_sp < 2) return -1; // error
        // BUGBUG: offset_t
        cycle_start = cycle_stack[--cycle_sp];
        cycle = (Cycle *)(output_queue + cycle_start);
        if (token[0] == '>') {
            cycle->speed = SPEED_1; // BUGBUG: speed_t
            cycle->count = 1;
            // BUGBUG: offset_t
            last_branch_offset = cycle_stack[--cycle_sp]; // offset to the previous branch placeholder
            if (last_branch_offset != cycle_start) {
                output_queue[last_branch_offset] = output_queue_length;
            }
            alter = (Alter *)(output_queue + cycle_start + sizeof(Cycle));
            alter->modulus = instruction_count;
            output_queue[output_queue_length++] = IL_BCNE;
            output_queue[output_queue_length++] = cycle_start + sizeof(Cycle) + sizeof(Alter);
        } else {
            cycle->speed = ((speed_t)cycle_weight << 8);
            cycle->count = instruction_count;
        }
        cycle_weight = cycle_stack[--cycle_sp] + 1;
        instruction_count = cycle_stack[--cycle_sp] + 1;
        output_queue[output_queue_length++] = IL_BCNE;
        // BUGBUG: offset_t
        output_queue[output_queue_length++] = cycle_start + sizeof(Cycle);
        return 1;
    }

    if (instr(" :=*@!-+?", token[0]) && token[1] == '\0') {
        int pre = precedence_of(token[0]);
        while (operator_sp > 0) {
            char last = operator_stack[operator_sp-1];
            if (instr(OPEN_CLOSE, last)) break;
            lastp = precedence_of(last);
            if (lastp >= pre) {
                --operator_sp;
                if (apply_operator(last) < 0) {
                   return -1;
                }
            } else break;
        }
        if (token[0] != ' ') {
            operator_stack[operator_sp++] = token[0];
        }
        return 1;
    }

    // apply unary operators here
    while (operator_sp > 0) {
        char last = operator_stack[operator_sp-1];
        // KLUDGE: is this right?
        if (instr(":=?+-", last)) {
            --operator_sp;
            if (apply_operator(last) < 0) {
                return -1;
            }
        } else break;
    }

    // from here on there *will* be an event emitted
    // so check if we are computing an event chain
    if (operator_sp > 0 && operator_stack[operator_sp-1] == '<') {
        // BUGBUG: offset_t?
        cycle_start = cycle_stack[cycle_sp-1];
        // BUGBUG: offset_t?
        last_branch_offset = cycle_stack[cycle_sp-2]; // offset to the prior branch jump target
        if (last_branch_offset != cycle_start) {
            // BUGBUG: offset_t
            output_queue[last_branch_offset] = output_queue_length;
        }
        output_queue[output_queue_length++] = IL_DBCNE;
        // BUGBUG: offset_t?
        cycle_stack[cycle_sp-2] = output_queue_length;
        // BUGBUG: offset_t?
        output_queue[output_queue_length++] = 0;
    }

    if (token[0] == '<' && token[1] == '\0') {
        // fprintf(stderr, "open alternate");
        cycle_stack[cycle_sp++] = instruction_count;
        cycle_stack[cycle_sp++] = cycle_weight;
        // BUGBUG: offset_t
        cycle_stack[cycle_sp++] = output_queue_length;
        // BUGBUG: offset_t
        cycle_stack[cycle_sp++] = output_queue_length;
        if (cycle_sp >= CYCLE_STACK_SIZE) {
            error(ERROR_CYCLE_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        output_queue[output_queue_length++] = IL_CYCLE;
        // BUGBUG: better way to allocate?
        output_queue[output_queue_length++] = 0; // speed_t lo 
        output_queue[output_queue_length++] = 0; // speed_t hi
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = IL_ALTER;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        operator_stack[operator_sp++] = token[0];
        if (operator_sp >= OPERATOR_STACK_SIZE) {
            error(ERROR_OPERATOR_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        instruction_count = 0;
        cycle_weight = 0;
        return 1;
    }

    if (token[0] == '[' && token[1] == '\0') {
        cycle_stack[cycle_sp++] = instruction_count;
        cycle_stack[cycle_sp++] = cycle_weight;
        // BUGBUG: offset_t
        cycle_stack[cycle_sp++] = output_queue_length;
        if (cycle_sp >= CYCLE_STACK_SIZE) {
            error(ERROR_CYCLE_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        // emit event
        output_queue[output_queue_length++] = IL_CYCLE;
        // BUGBUG: better way to allocate?
        output_queue[output_queue_length++] = 0; // speed_t lo
        output_queue[output_queue_length++] = 0; // speed_t hi
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        if (operator_sp >= OPERATOR_STACK_SIZE) {
            error(ERROR_OPERATOR_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        operator_stack[operator_sp++] = token[0];
        instruction_count = 0;
        cycle_weight = 0;
        return 1;
    }

    /* default: a normal token */
    instruction_count += 1;
    cycle_weight += 1;
    output_queue[output_queue_length++] = parse_token();
    return 1;

}

CycleFrame cycle_activations[ACTIVATION_STACK_SIZE];

void swap_code_buffers() {
    // swap output and playback buffers
    uint8_t *temp = output_queue;
    output_queue = playback_buffer;
    playback_buffer = temp;
}

void reset_playback_state() {
    // start engine
    int i;
    CycleFrame *frame;
    for (i = 0; i < MAX_CHANNELS; i++) {
        channel_playback_queue[i] = channel_compile_index[i] >= 0 ? playback_buffer + channel_compile_index[i] : NULL;
        channel_playback_index[i] = channel_playback_queue[i];
        frame = cycle_activations + (ACTIVATION_STACK_SIZE / MAX_CHANNELS) * i;
        // BUGBUG: speed_t
        frame->speed = SPEED_1;
        frame->count = -1;
        frame->skip = 0;
        channel_cycle_frame[i] = frame;
        channel_timer[i] = UINT16_MAX;

    }
}

int update_channels() {
    uint8_t event;
    uint8_t prior_event;
    uint8_t event_type;
    uint8_t event_flags;
    uint32_t time_increment;
    speed_t speed;
    CycleFrame *frame;
    CycleFrame *next;
    int playing_channels = MAX_CHANNELS;
    int i;
    for (i = 0; i < MAX_CHANNELS; i++) {
        if (channel_playback_queue[i] == NULL) {
            playing_channels--;
            continue;
        }
        if (channel_timer[i] < (UINT16_MAX - BASE_CYCLE_FRACTION)) {
            channel_timer[i] -= BASE_CYCLE_FRACTION;
            continue;
        }
        // time to read next event
        frame = channel_cycle_frame[i];
        event_flags = prior_event = 0;
        while (1) {
            event = *(channel_playback_index[i]++);
            if (event < 0x80) {
                if (event == ILT_LAST_NOTE) {
                    // copy last note
                    event = channel_note[i];
                } else if (event == ILT_ADSR) {
                    event = channel_adsr[i];
                } else if (event == ILT_KEY) {
                    event = channel_key[i];
                } else if (event == ILT_SCALE) {
                    event = channel_scale[i];
                } else if (event == ILT_TUNING) {
                    event = 0; // TODO: implement tuning
                } else if (event >= ILT_CHANNEL_RANGE_START && event <= ILT_CHANNEL_RANGE_END) {
                    // channel sample
                    int ch = event - ILT_CHANNEL_RANGE_START;
                    if (channel_playback_queue[ch] != NULL) {
                        event = channel_note[ch];
                    } else {
                        event = 0; // no sample playing, treat as rest
                    }
                }
                switch (event_flags) {
                    case ILF_ADD:
                        // BUGBUG: note math
                        event = (event + prior_event) & 0x7f;
                        break;
                    case ILF_SUB:
                        // BUGBUG: note math
                        event = (prior_event - event) & 0x7f;
                        break;
                    case ILF_SET:
                        switch (prior_event) {
                            case ILT_LAST_NOTE:
                                channel_note[i] = event;
                                break;
                            case ILT_ADSR:
                                channel_adsr[i] = event;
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
                            default:
                                break;
                        }
                        continue;
                    case IL_OP_ADD:
                    case IL_OP_SUB:
                    case IL_OP_SET:
                        event_flags = event_flags & 0x0f;
                        prior_event = event;
                        continue;
                    default:
                        break;
                }
                event_flags = 0;
                prior_event = event;
                break; /* normal event */
            }
            event_flags = event & 0x0f;
            event_type = event & 0xf0;
            if (event_type == IL_CYCLE) {
                // push new cycle frame
                next = frame + 1;
                // BUGBUG: speed_t
                speed = (speed_t)*(channel_playback_index[i] + 1);
                speed = speed << 8;
                speed |= (speed_t)*(channel_playback_index[i]); // alternate branch speed stored in the compiled stream
                channel_playback_index[i] += sizeof(speed_t);
                next->count = *(channel_playback_index[i]++);
                next->skip = *(channel_playback_index[i]++);
                next->skip += frame->skip;
                // BUGBUG: speed_t multiply
                time_increment = frame->speed;
                time_increment *= speed;
                next->speed = time_increment >> 8; // compose parent speed with branch speed
                frame = next;

            } else if (event_type == IL_OP) {
                event_flags = event;

            } else if (event_type == IL_ALTER) {
                // push new cycle frame
                uint8_t modulus = *(channel_playback_index[i]++); 
                uint8_t *index_ptr = channel_playback_index[i]++; // branch index pointer for deterministic alternation
                if (*index_ptr == modulus) {
                    *index_ptr = 0;
                }
                next = frame + 1;
                next->speed = frame->speed; // inherit parent speed
                if (*index_ptr == 0xff) {
                    // random switch, pick a random branch
                    next->count = randint();
                } else {
                    next->count = (*index_ptr)++;
                }
                next->count = next->count % modulus;
                next->skip = frame->skip;
                frame = next;

            } else if (event_type == IL_BCNE) {
                // if count > 0, jump to the cycle start offset
                uint8_t cycle_start = *(channel_playback_index[i]++);
                if (frame->count <= 0) {
                    // POP STACK
                    frame = frame - 1;
                    frame->count--;
                } else {
                    // jump back to cycle start
                    channel_playback_index[i] = playback_buffer + cycle_start;
                }

            } else if (event_type == IL_DBCNE) {
                uint8_t cycle_skip = *(channel_playback_index[i]++); // skip offset for the next branch entry
                if (frame->count != 0) {
                    // consume one event and skip ahead
                    frame->count--;
                    channel_playback_index[i] = playback_buffer + cycle_skip;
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
        // transpose 
        if (event > ILT_RELATIVE_NOTE_RANGE_START && event <= ILT_RELATIVE_NOTE_RANGE_END) {
            event -= ILT_RELATIVE_NOTE_RANGE_START;
            event = SCALES[channel_scale[i]][event];
            event = event + channel_key[i];
        }
        // normal event
        channel_note[i] = event;
        channel_ticks[i] = 0;
        speed = frame->speed;
        // BUGBUG: speed_t is a 16 bit now
        time_increment = 0x78000; //(BASE_CPS * BASE_CYCLE_FRACTION * 256);
        time_increment = time_increment / speed;
        channel_timer[i] += time_increment;
        // TODO: check if still wrapped
        frame->count--;
    }

    return playing_channels;
}
