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
#include "scales.h"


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
    uint8_t modulus; // 
    uint8_t index; // last count index used by alternation
} Alter;

typedef struct __PACKED__ {
    uint8_t il_code;
    offset_t offset; // jump offset within the compiled event stream
} Branch;

typedef struct __PACKED__ {
    uint8_t instruction_count;
    uint8_t cycle_weight;
    Cycle* cycle;
    Branch* last_branch;
    // TODO: last and prior events
} ParseContext;

const uint8_t *token_src;
offset_t token_src_index;
offset_t token_src_next_line_index;
offset_t token_src_line_length;
uint8_t *output_queue;
uint8_t *playback_buffer;
// BUGBUG: offset_t
offset_t output_queue_length;
// BUGBUG: offset_t
offset_t output_queue_capacity;
char token[MAX_TOKEN_LEN];

uint8_t error_code;
uint8_t error_op;
int8_t  error_index;

int16_t channel_compile_index[MAX_CHANNELS];

uint8_t *channel_playback_queue[MAX_CHANNELS];
uint8_t *channel_playback_index[MAX_CHANNELS];
CycleActivation *channel_cycle_frame[MAX_CHANNELS];

uint8_t channel_note[MAX_CHANNELS];
uint8_t channel_last_note[MAX_CHANNELS];
uint8_t channel_key[MAX_CHANNELS];
uint8_t channel_scale[MAX_CHANNELS];
uint8_t channel_modulus[MAX_CHANNELS];
uint8_t channel_adsr[MAX_CHANNELS];
uint8_t channel_tuning[MAX_CHANNELS];
uint8_t channel_ticks[MAX_CHANNELS];
uint16_t channel_timer[MAX_CHANNELS];
uint16_t global_clock;

uint8_t operator_stack[OPERATOR_STACK_SIZE];
int16_t operator_sp;


ParseContext parse_stack[PARSE_STACK_SIZE];
ParseContext *cycle_sp;

static const char *OPEN_CLOSE = "<>[]";
static const char *OPERATORS = ":=@!*+-?";
static const char *WHITESPACE = " \r\n\t";
static const char COMMENT_CHAR = ';';
static const char NEWLINE_TOKEN = '\n';

static bool should_play_event(uint8_t skip) {
    if (skip == 0) {
        return true;
    }
    /* skip starts at 1 for the first '?', so use skip+1 as the denominator. */
    return (randbyte() % (uint8_t)(skip + 1)) == 0;
}

inline void error(uint8_t code, char op, int8_t index) {
    error_code = code;
    error_op = op;
    error_index = index; // token index in the source stream
}

void init_context(const uint8_t *src, uint8_t *dst_r, uint8_t *dst_s, offset_t queue_cap, offset_t line_length) {
    token_src = src;
    output_queue = dst_r;
    playback_buffer = dst_s;  
    output_queue_capacity = queue_cap;
    token_src_line_length = line_length;
    channel_note[0] = 0;
    channel_note[1] = 0;
    channel_last_note[0] = ILT_KEY_DEFAULT;
    channel_last_note[1] = ILT_KEY_DEFAULT;
    channel_key[0] = ILT_KEY_DEFAULT;
    channel_key[1] = ILT_KEY_DEFAULT;
    channel_scale[0] = 0;
    channel_scale[1] = 0;
    channel_modulus[0] = SCALE_MODULUS[0];
    channel_modulus[1] = SCALE_MODULUS[0];
    channel_adsr[0] = 0;
    channel_adsr[1] = 0;
    channel_tuning[0] = 1;
    channel_tuning[1] = 1;
    memset(channel_playback_queue, 0, sizeof(channel_playback_queue));
}

void reset_compiler_state() {
    // BUGBUG: could be more efficient to do a single memset of all compiler vars, but this is more explicit
    error_code = 0;
    operator_sp = 0;
    output_queue_length = 0;
    token_src_index = 0;
    token_src_next_line_index = token_src_line_length;

    // reset the parse stack
    cycle_sp = parse_stack;
    cycle_sp->instruction_count = 0;
    cycle_sp->cycle_weight = 0;
    cycle_sp->cycle = 0;
    cycle_sp->last_branch = 0;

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
int8_t read_token() {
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

static int8_t precedence_of(char op) {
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
    int8_t octave;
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
        v = v & 0x0f; // limit relative note bend to 4 bits
        return ILT_RELATIVE_NOTE_RANGE_START + v;
    }

    if (c == 'r' && token[1] == 'a') {
        return ILT_RAND_NOTE;
    } else if (c == 'n' && token[1] == '\0') {
        return ILT_LAST_NOTE;
    } else if (c == 'a' && token[1] == 'd') {
        return ILT_ADSR;
    } else if (c == 'k' && token[1] == 'e') {
        return ILT_KEY;
    } else if (c == 't' && token[1] == 'u') {
        return ILT_TUNING;
    } else if (c == 's' && token[1] == 'c') {
        return ILT_SCALE;
    } else if (c == 'm' && token[1] == 'o') {
        return ILT_MODULUS;
    }

    if (token[0] == 'k' && token[1] == 'd') {
        return 85; // kick
    } else if (token[0] == 'b' && token[1] == 'd') {
        return 85; // kick
    } else if (token[0] == 'h' && token[1] == 'h') {
        return 86; // hihat
    } else if (token[0] == 's' && token[1] == 'n') {
        return 87; // snare
    } else if (token[0] == 'c' && token[1] == 'r') {
        return 88; // crash
    } else if (token[0] == 'c' && token[1] == 'h' && token[2] >= '0' && token[2] < '8') {
        v = token[2] - '0';
        return ILT_CHANNEL_RANGE_START + v;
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
        // assigning a note value based on c4
        // could use a relative value based on current key but would need to do scale math
        octave = 3; // default octave-1
        if (c >= '0' && c <= '9') {
            octave = c - '0' - 1;
        }
        v += MUL_12[octave];
        if (v < 1 || v > 84) {
            return 0; // out of range
        }
        return v;
    }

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

static int8_t apply_operator(uint8_t op) {
    // BUGBUG: offset_t
    uint8_t *cycle_start;
    uint8_t multiplier;
    uint8_t evt;
    Cycle *cycle;
    Alter *alter;
    Branch *bcne;
    uint8_t prior;
    
    if (op == ' ') {
        return 0; /* no-op */
    }

    if (op == '@') {
        /* weight */
        /* TODO: needs to trickle up? */
        /* TODO: should this be a divide? */
        multiplier = output_queue[--output_queue_length];
        multiplier = multiplier & 0x0f; // KLUDGE: relative number event
        bcne = (Branch *)(output_queue + output_queue_length - sizeof(Branch));
        if (bcne->il_code == IL_BCNE) {
            /* existing cycle, reduce cycle speed */
            cycle = (Cycle *)(output_queue + bcne->offset - sizeof(Cycle));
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
            cycle_start = output_queue + output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (Branch *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = (offset_t)(cycle_start - output_queue);
            output_queue_length += sizeof(Branch);
        }
        cycle_sp->instruction_count -= 1;
        // add the total event weight
        cycle_sp->cycle_weight += multiplier - 2;
        return 1;
    }

    if (op == '!') {
        /* repeat plays an event multiple times without increasing speed */
        multiplier = output_queue[--output_queue_length];
        multiplier = multiplier & 0x0f; // KLUDGE: relative number event
        bcne = (Branch *)(output_queue + output_queue_length - sizeof(Branch));
        if (bcne->il_code == IL_BCNE) {
            /* existing cycle, increase count, leave speed */
            cycle = (Cycle *)(output_queue + bcne->offset - sizeof(Cycle));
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
            cycle_start = output_queue + output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (Branch *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = (offset_t)(cycle_start - output_queue);
            output_queue_length += sizeof(Branch);
        }
        // subtract the instruction count for the repeat operator
        cycle_sp->instruction_count -= 1;
        // add the number of events that will be repeated
        cycle_sp->cycle_weight += multiplier - 2;
        return 1;
    }

    if (op == '*') {
        /* multiply plays an event multiple times within the space of one note */
        multiplier = output_queue[--output_queue_length];
        multiplier = multiplier & 0x0f; // KLUDGE: relative number event
        bcne = (Branch *)(output_queue + output_queue_length - sizeof(Branch));
        if (bcne->il_code == IL_BCNE) {
            /* existing cycle, increase cycle speed and number of repetitions */
            cycle = (Cycle *)(output_queue + bcne->offset - sizeof(Cycle));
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
            cycle_start = output_queue + output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (Branch *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = (offset_t)(cycle_start - output_queue);
            output_queue_length += sizeof(Branch);
        }
        cycle_sp->instruction_count -= 1;
        cycle_sp->cycle_weight -= 1;

        return 1;
    }

    if (op == '?') {
        /* skip halves the chance of playing an event or a rest */
        if (cycle_sp->cycle_weight == 0) {
            /* start of cycle, check if we are in a <? */
            if (operator_sp == 0 || operator_stack[operator_sp-1] != '<') {
                error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
                return -1;
            }
            alter = (Alter *)(cycle_sp->cycle + 1);
            alter->index = -1; // mark the branch index as random selection
            return 1;

        }
        bcne = (Branch *)(output_queue + output_queue_length - sizeof(Branch));
        if (bcne->il_code == IL_BCNE) {
            /* existing cycle, increase speed and number of repetitions */
            cycle = (Cycle *)(output_queue + bcne->offset - sizeof(Cycle));
            cycle->skip = cycle->skip + 1;

        } else {
            /* create a new cycle with one event */
            evt = output_queue[--output_queue_length];
            cycle = (Cycle *)(output_queue + output_queue_length);
            cycle->il_code = IL_CYCLE;
            cycle->speed = SPEED_1; // BUGBUG: speed_t
            cycle->count = 1;
            cycle->skip = 1;
            cycle_start = output_queue + output_queue_length;
            output_queue[output_queue_length++] = evt;
            bcne = (Branch *)(output_queue + output_queue_length);
            bcne->il_code = IL_BCNE;
            bcne->offset = (offset_t)(cycle_start - output_queue);
            output_queue_length += sizeof(Branch);
        }

        return 1;
    }

    if (op == '=') {
        /* variable assignment */
        if (cycle_sp->instruction_count == 0) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;            
        } 
        prior = output_queue[output_queue_length-1];
        if (prior < ILT_VAR_RANGE_START || prior >= ILT_VAR_RANGE_END) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;
        }
        output_queue[output_queue_length-1] = IL_OP_SET;
        output_queue[output_queue_length++] = prior;
        cycle_sp->cycle_weight -= 2;
        cycle_sp->instruction_count -= 1;
        return 1;
    }

    if (op == ':') {
        /* channel assignment */
        if (cycle_sp->instruction_count == 0) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;            
        } 
        // check if the prior token is a channel assignment
        prior = output_queue[output_queue_length-1]; 
        if (prior < ILT_CHANNEL_RANGE_START || prior >= ILT_CHANNEL_RANGE_END) {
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
        if (cycle_sp->instruction_count == 0) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;            
        } 
        // this should be legal or instruction count would have been 0
        prior = output_queue[output_queue_length-1];
        if (prior >= ILT_CHANNEL_RANGE_END) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;
        }
        /* simple note event, modify the constant value */
        output_queue[output_queue_length-1] = IL_OP | (op == '+' ? ILF_ADD : ILF_SUB);
        output_queue[output_queue_length++] = prior;
        cycle_sp->cycle_weight -= 1;
        cycle_sp->instruction_count -= 1;
        return 1;
    }

    // error
    error(ERROR_UNSUPPORTED_OPERATOR, op, token_src_index);
    return -1;
}


int8_t compile_token() {
    Cycle *cycle;
    int8_t pre;
    int8_t lastp;
    char last;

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
        return 1;
    }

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
        if (cycle_sp < parse_stack) return -1; // error
        cycle = cycle_sp->cycle;
        if (token[0] == '>') {
            cycle->speed = SPEED_1; // BUGBUG: speed_t
            cycle->count = 1;
            // BUGBUG: offset_t
            if (cycle_sp->last_branch != 0) {
                cycle_sp->last_branch->offset = (offset_t)(output_queue_length);
            }
            ((Alter *)(cycle + 1))->modulus = cycle_sp->instruction_count;
            ((Branch *)(output_queue + output_queue_length))->il_code = IL_BCNE;
            // BUGBUG: offset_t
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
        return 1;
    }

    if (instr(" :=*@!-+?", token[0]) && token[1] == '\0') {
        pre = precedence_of(token[0]);
        while (operator_sp > 0) {
            last = operator_stack[operator_sp-1];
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
        last = operator_stack[operator_sp-1];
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
        if (cycle_sp->last_branch != 0) {
            // BUGBUG: offset_t
            cycle_sp->last_branch->offset = (offset_t)(output_queue_length);
        }
        cycle_sp->last_branch = (Branch *)(output_queue + output_queue_length);
        output_queue[output_queue_length++] = IL_DBCNE;
        // BUGBUG: offset_t?
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
    }

    if (token[0] == '<' && token[1] == '\0') {
        cycle_sp++;
        if (cycle_sp >= parse_stack + PARSE_STACK_SIZE) {
            error(ERROR_CYCLE_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        cycle_sp->instruction_count = 0;
        cycle_sp->cycle_weight = 0;
        cycle_sp->cycle = (Cycle *)(output_queue + output_queue_length);
        cycle_sp->last_branch = 0;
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
        return 1;
    }

    if (token[0] == '[' && token[1] == '\0') {
        cycle_sp++;
        if (cycle_sp >= parse_stack + PARSE_STACK_SIZE) {
            error(ERROR_CYCLE_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        cycle_sp->instruction_count = 0;
        cycle_sp->cycle_weight = 0;
        cycle_sp->cycle = (Cycle *)(output_queue + output_queue_length);
        cycle_sp->last_branch = 0;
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
        return 1;
    }

    /* default: a normal token */
    cycle_sp->instruction_count += 1;
    cycle_sp->cycle_weight += 1;
    output_queue[output_queue_length++] = parse_token();
    return 1;

}

CycleActivation cycle_activations[ACTIVATION_STACK_SIZE];

void swap_code_buffers() {
    // swap output and playback buffers
    uint8_t *temp = output_queue;
    output_queue = playback_buffer;
    playback_buffer = temp;
}

void reset_playback_state() {
    // start engine
    uint8_t i;
    CycleActivation *frame;
    for (i = 0; i < MAX_CHANNELS; i++) {
        channel_playback_queue[i] = channel_compile_index[i] >= 0 ? playback_buffer + channel_compile_index[i] : NULL;
        channel_playback_index[i] = channel_playback_queue[i];
        frame = cycle_activations + (ACTIVATION_STACK_SIZE / MAX_CHANNELS) * i;
        // BUGBUG: speed_t
        frame->speed = SPEED_1;
        frame->count = -1;
        frame->skip = 0;
        channel_cycle_frame[i] = frame;
        channel_timer[i] = 0;;

    }
    global_clock = -BASE_CYCLE_FRACTION; // so first update increments to 0
}

uint8_t eval_note(uint8_t channel, uint8_t event) {
    if (event == ILT_RAND_NOTE) {
        event = randbyte() % ILT_NOTE_RANGE_END;
    } else if (event == ILT_LAST_NOTE) {
        // copy last note
        event = channel_last_note[channel];
    } else if (event == ILT_ADSR) {
        event = channel_adsr[channel];
    } else if (event == ILT_KEY) {
        event = channel_key[channel];
    } else if (event == ILT_SCALE) {
        event = channel_scale[channel];
    } else if (event == ILT_TUNING) {
        event = 0; // TODO: implement tuning
    } else if (event >= ILT_CHANNEL_RANGE_START) {
        // channel sample
        uint8_t ch = event - ILT_CHANNEL_RANGE_START;
        event = channel_note[ch];
    } else if (event == ILT_MODULUS) {
        event = channel_modulus[channel];
    } else if (event >= ILT_RELATIVE_NOTE_RANGE_START && event < ILT_RELATIVE_NOTE_RANGE_END) {
        event -= ILT_RELATIVE_NOTE_RANGE_START;
        event = SCALES[channel_scale[channel]][event];
        event = event + channel_key[channel];
    }
    return event;
}

uint8_t eval_relative(uint8_t channel, uint8_t event) {
    if (event >= ILT_RELATIVE_NOTE_RANGE_START && event < ILT_RELATIVE_NOTE_RANGE_END) {
        event -= ILT_RELATIVE_NOTE_RANGE_START;
        return event << 1;
    }
    if (event == ILT_RAND_NOTE) {
        // BUGBUG: replace modulo
        event = randbyte() % ILT_NOTE_RANGE_END;
    } else if (event == ILT_LAST_NOTE) {
        // copy last note
        event = channel_last_note[channel];
    } else if (event == ILT_ADSR) {
        event = channel_adsr[channel];
    } else if (event == ILT_KEY) {
        event = channel_key[channel];
    } else if (event == ILT_SCALE) {
        event = channel_scale[channel];
    } else if (event == ILT_TUNING) {
        event = 0; // TODO: implement tuning
    } else if (event == ILT_MODULUS) {
        event = channel_modulus[channel];
    } else if (event >= ILT_CHANNEL_RANGE_START) {
        // channel sample
        uint8_t ch = event - ILT_CHANNEL_RANGE_START;
        event = channel_note[ch];
    }
    event = event - channel_key[channel];
    if (channel_modulus[channel] == 13) {
        event = MOD_13[event];
    } else if (channel_modulus[channel] == 12) {
        event = MOD_12[event];
    }
    event = INV_SCALES[channel_scale[channel]][event];
    return event;
}

uint8_t eval_note_key(uint8_t channel, uint8_t event) {
    uint8_t key = channel_key[channel];
    if (event >= ILT_RELATIVE_NOTE_RANGE_START && event < ILT_RELATIVE_NOTE_RANGE_END) {
        return key;
    } else if (event == ILT_LAST_NOTE) {
        // copy last note
        event = channel_last_note[channel];
    } else if (event >= ILT_CHANNEL_RANGE_START) {
        // BUGGBUG: second lookup (could be more efficient)
        uint8_t ch = event - ILT_CHANNEL_RANGE_START;
        event = channel_note[ch];
    }  
    event = event - key; 
    if (event < channel_modulus[channel]) {
        return key;
    }
    event = DIV_12[event];
    event = event & 0x0f; // limit to 4 bits
    event = MUL_12[event];
    key += event;
    return key;
}


int8_t update_channels() {
    uint8_t event;
    uint8_t prior_event;
    uint8_t event_type;
    uint8_t event_flags;
    uint8_t key;
    uint32_t time_increment;
    speed_t speed;
    CycleActivation *frame;
    CycleActivation *next;
    offset_t cycle_start;
    uint8_t playing_channels = MAX_CHANNELS;
    int8_t i;
    uint16_t delta; // BUGBUG: remove
    global_clock += BASE_CYCLE_FRACTION;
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
        event_flags = prior_event = 0;
        while (1) {
            event = *(channel_playback_index[i]++);
            if (event < 0x80) {
                switch (event_flags) {
                    case ILF_ADD:
                        key = eval_note_key(i, prior_event);
                        prior_event = eval_relative(i, prior_event);
                        event = eval_relative(i, event);
// #ifndef __CC65__
// printf("ADD channel %d: prior_event=%d, event=%d, key=%d\n", i, prior_event, event, key);
// #endif
                        event = prior_event + event;
                        prior_event = event & 1; // half-step remainder
                        event = event >> 1;
                        event = scale_step(channel_scale[i], event);
                        event = SCALES[channel_scale[i]][event];
                        event = event + prior_event + key;
                        break;
                    case ILF_SUB:
                        key = eval_note_key(i, prior_event);
                        prior_event = eval_relative(i, prior_event);
                        event = eval_relative(i, event);
// #ifndef __CC65__
// printf("SUB channel %d: prior_event=%d, event=%d, key=%d\n", i, prior_event, event, key);
// #endif
                        event = prior_event - event;
                        prior_event = event & 1; // half-step remainder
                        if (event > 128) {
                            event = event >> 1;
                            event = event | 0x80; // negative 
                        } else {
                            event = event >> 1;
                        }
                        event = scale_step(channel_scale[i], event);
                        event = SCALES[channel_scale[i]][event];
                        event = event + prior_event + key;
                        break;
                    case ILF_SET:
                        if (event >= ILT_RELATIVE_NOTE_RANGE_START && event < ILT_RELATIVE_NOTE_RANGE_END) {
                            event -= ILT_RELATIVE_NOTE_RANGE_START; // BUGBUG could be more efficient
                        }
                        switch (prior_event) {
                            case ILT_LAST_NOTE:
                                channel_last_note[i] = event;
                                break;
                            case ILT_ADSR:
                                channel_adsr[i] = event;
                                break;
                            case ILT_KEY:
                                channel_key[i] = event;
                                break;
                            case ILT_SCALE:
                                channel_scale[i] = event;
                                channel_modulus[i] = SCALE_MODULUS[event];
                                break;
                            case ILT_MODULUS:
                                channel_modulus[i] = event;
                                break;
                            case ILT_TUNING:
                                channel_tuning[i] = event;
                                break;
                            default:
                                break;
                        }
// #ifndef __CC65__
// printf("SET channel %d: prior_event=%d, event=%d\n", i, prior_event, event);
// #endif
                        event_flags = 0;
                        prior_event = event;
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
                speed = (speed_t)*((speed_t *)channel_playback_index[i]);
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
                    next->count = randbyte();
                } else {
                    next->count = (*index_ptr)++;
                }
                next->count = next->count % modulus;
                next->skip = frame->skip;
                frame = next;

            } else if (event_type == IL_BCNE) {
                // if count > 0, jump to the cycle start offset
                cycle_start = *((offset_t *)(channel_playback_index[i]));
                if (frame->count <= 0) {
                    // pop stack and continue
                    frame = frame - 1;
                    frame->count--;
                    // go to next event after the branch
                    channel_playback_index[i] += sizeof(offset_t);
                } else {
                    // jump back to cycle start
                    channel_playback_index[i] = playback_buffer + cycle_start;
                }

            } else if (event_type == IL_DBCNE) {
                cycle_start = *((offset_t *)(channel_playback_index[i]));
                if (frame->count != 0) {
                    // consume one event and skip ahead
                    frame->count--;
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
        // transpose 
        if (event != 0 && !should_play_event(frame->skip)) {
            event = 0;
        } else {
            // convert
            event = eval_note(i, event);
        }

        // normal event
        channel_note[i] = event;
        channel_ticks[i] = 0;
        speed = frame->speed;
        // BUGBUG:  CC65 doesn't do this math correctly
        time_increment = 0x78000; //(BASE_CPS * BASE_CYCLE_FRACTION * 256);
        time_increment = time_increment / speed;
        channel_timer[i] += time_increment;
        // TODO: check if still wrapped (need to skip next event)?
        frame->count--;
    }

    return playing_channels;
}
