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
int output_queue_length;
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
uint8_t channel_ticks[MAX_CHANNELS];
uint16_t channel_timer[MAX_CHANNELS];

int8_t operator_stack[OPERATOR_STACK_SIZE];
int operator_sp;
int8_t cycle_stack[CYCLE_STACK_SIZE];
int cycle_sp; 
int8_t event_count = 0;
int8_t instruction_count = 0;

static const char *OPEN_CLOSE = "<>[]";
static const char *OPERATORS = ":@!*+-?";
static const char *WHITESPACE = " \r\n\t";
static const char COMMENT_CHAR = ';';
static const char NEWLINE_TOKEN = '\n';

typedef enum { ITEM_TOKEN = 0, ITEM_EVENT = 1 } ItemKind;

typedef struct __PACKED__ {
    int8_t il_code;
    int8_t speed;
    int8_t count;
    int8_t skip;
} Cycle;

typedef struct __PACKED__ {
    int8_t il_code;
    int8_t speed;
    int8_t count;
    int8_t skip;
    int8_t index;
} Alter;

typedef struct __PACKED__ {
    int8_t il_code;
    int8_t offset;
} DBCNE;

typedef struct __PACKED__ {
    int8_t il_code;
    int8_t offset;
} BCNE;


inline void error(uint8_t code, char op, int index) {
    error_code = code;
    error_op = op;
    error_index = index;
}

void init_context(const uint8_t *src, uint8_t *dst_r, uint8_t *dst_s, int queue_cap, int line_length) {
    token_src = src;
    output_queue = dst_r;
    playback_buffer = dst_s;  
    output_queue_capacity = queue_cap;
    token_src_line_length = line_length;
    memset(channel_playback_queue, 0, sizeof(channel_playback_queue));
}

void reset_compiler_state() {
    error_code = 0;
    event_count = 0;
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
        return IL_NOTE;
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
            return ILT_CHANNEL + v; // channel sample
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

    return 0; // unrecognized token
}

static int8_t cycle_speed_div(int8_t speed, int8_t divisor) {
    return (divisor != 0)? speed / divisor : speed;
}

static int8_t cycle_speed_mul(int8_t speed, int8_t multiplier) {
    return (multiplier != 0)? speed * multiplier : speed;
}

static int apply_operator(int8_t op) {
    int cycle_start;
    int8_t multiplier;
    uint8_t evt;
    Cycle *cycle;
    Alter *alter;
    uint8_t prior;
    
    if (op == ' ') {
        return 0; /* no-op */
    }

    if (op == '@') {
        /* slow down */
        /* TODO: needs to trickle up? */
        multiplier = output_queue[--output_queue_length];
        if (output_queue[output_queue_length-2] == IL_BCNE) {
            cycle_start = output_queue[output_queue_length-1];
            /* existing cycle, reduce speed */
            cycle = (Cycle *)(output_queue + cycle_start);
            cycle->speed = cycle_speed_div(cycle->speed, multiplier);
        } else {
            /* create a new cycle with one event */
            evt = output_queue[--output_queue_length];
            cycle_start = output_queue_length;
            output_queue[output_queue_length++] = IL_CYCLE;
            output_queue[output_queue_length++] = cycle_speed_div(1, multiplier);
            output_queue[output_queue_length++] = 1;
            output_queue[output_queue_length++] = 0;
            output_queue[output_queue_length++] = evt;
            output_queue[output_queue_length++] = IL_BCNE;
            output_queue[output_queue_length++] = cycle_start;
        }
        instruction_count -= 1;
        event_count -= 1;
        return 1;
    }

    if (op == '!') {
        /* repeat */
        multiplier = output_queue[--output_queue_length];
        if (output_queue[output_queue_length-2] == IL_BCNE) {
            cycle_start = output_queue[output_queue_length-1];
            /* existing cycle, increase count, leave speed */
            cycle = (Cycle *)(output_queue + cycle_start);
            cycle->count = cycle->count * multiplier;
        } else {
            /* create a new cycle with one event */
            evt = output_queue[--output_queue_length];
            cycle_start = output_queue_length;
            output_queue[output_queue_length++] = IL_CYCLE;
            output_queue[output_queue_length++] = 1;
            output_queue[output_queue_length++] = multiplier;
            output_queue[output_queue_length++] = 0;
            output_queue[output_queue_length++] = evt;
            output_queue[output_queue_length++] = IL_BCNE;
            output_queue[output_queue_length++] = cycle_start;
        }
        // subtract the instruction count for the repeat operator
        instruction_count -= 1;
        // add the number of events that will be repeated
        event_count += multiplier - 2;
        return 1;
    }

    if (op == '*') {
        /* multiply */
        multiplier = output_queue[--output_queue_length];
        if (output_queue[output_queue_length-2] == IL_BCNE) {
            cycle_start = output_queue[output_queue_length-1];
            /* existing cycle, increase speed and number of repetitions */
            cycle = (Cycle *)(output_queue + cycle_start);
            cycle->speed = cycle_speed_mul(cycle->speed, multiplier);
            cycle->count = cycle->count * multiplier;
        } else {
            /* create a new cycle with one event */
            evt = output_queue[--output_queue_length];
            cycle_start = output_queue_length;
            output_queue[output_queue_length++] = IL_CYCLE;
            output_queue[output_queue_length++] = multiplier;
            output_queue[output_queue_length++] = multiplier;
            output_queue[output_queue_length++] = 0;
            output_queue[output_queue_length++] = evt;
            output_queue[output_queue_length++] = IL_BCNE;
            output_queue[output_queue_length++] = cycle_start;
        }
        instruction_count -= 1;
        event_count -= 1;

        return 1;
    }

    if (op == '?') {
        /* random skip */
        if (event_count == 0) {
            /* start of cycle, check if we are in a <? */
            if (operator_sp == 0 || operator_stack[operator_sp-1] != '<') {
                error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
                return -1;
            }
            cycle_start = cycle_stack[cycle_sp-1];
            alter = (Alter *)(output_queue + cycle_start);
            alter->index = -1; // mark as random switch
            
        } else if (output_queue[output_queue_length-2] == IL_BCNE) {
            cycle_start = output_queue[output_queue_length-1];
            /* existing cycle, increase speed and number of repetitions */
            cycle = (Cycle *)(output_queue + cycle_start);
            cycle->skip = cycle->skip + 1;

        } else {
            /* create a new cycle with one event */
            evt = output_queue[--output_queue_length];
            
            cycle_start = output_queue_length;
            output_queue[output_queue_length++] = IL_CYCLE;
            output_queue[output_queue_length++] = 1;
            output_queue[output_queue_length++] = 1;
            output_queue[output_queue_length++] = 1;
            output_queue[output_queue_length++] = evt;
            output_queue[output_queue_length++] = IL_BCNE;
            output_queue[output_queue_length++] = cycle_start;
            
        }
        return 1;
    }

    if (op == ':') {
        /* channel assignment */
        // check if the last token is a channel assignment
        uint8_t ch = output_queue_length > 0 ? output_queue[output_queue_length-1] - ILT_CHANNEL : -1; 
        if (ch >= MAX_CHANNELS) {
            error(ERROR_CHANNEL_ASSIGNMENT_OUT_OF_BOUNDS, op, token_src_index);
            return -1;
        }
        if (output_queue_length == 1) {
            // pop the channel token if it's the only thing on the stack, since it won't be consumed by an event
            output_queue_length = 0; 
        } else {
            // otherwise overwrite the token with the channel assignment
            output_queue[output_queue_length-1] = IL_STOP;
        }
        /* mark compile index for this channel so we know where to patch in playback buffer later */
        channel_compile_index[ch] = output_queue_length;
        return 1;
    }

    if (op == '+' || op == '-') {
        if (event_count == 0) {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;            
        } 
        prior = output_queue[output_queue_length-1];
        if (prior == IL_NOTE) {
            output_queue[output_queue_length-1] |= (op == '+') ? ILF_ADD : ILF_SUB;
            return 1;

        } else if (prior < 0x80) {
            /* simple note event, modify the note value */
            output_queue[output_queue_length-1] = IL_OP | (op == '+' ? ILF_ADD : ILF_SUB);
            output_queue[output_queue_length++] = prior;
            return 1;

        } else {
            error(ERROR_UNEXPECTED_OPERATOR, op, token_src_index);
            return -1;
        }
    }

    // error
    error(ERROR_UNSUPPORTED_OPERATOR, op, token_src_index);
    return -1;
}


int compile_token() {
    uint8_t cycle_start;
    Cycle *cycle;
    int lastp;
    uint8_t last_branch_offset;

    if (read_token() == 0) {
        /* after all tokens processed, apply remaining operators */
        while (operator_sp > 0) {
            int8_t op = operator_stack[--operator_sp];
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
        cycle_start = cycle_stack[--cycle_sp];
        cycle = (Cycle *)(output_queue + cycle_start);
        if (token[0] == ']') {
            cycle->speed = event_count;
        } else {
            uint8_t last_branch_offset = cycle_stack[--cycle_sp];
            if (last_branch_offset != cycle_start) {
                output_queue[last_branch_offset] = output_queue_length;
            }
        }
        cycle->count = instruction_count;
        event_count = cycle_stack[--cycle_sp] + 1;
        instruction_count = cycle_stack[--cycle_sp] + 1;
        output_queue[output_queue_length++] = IL_BCNE;
        output_queue[output_queue_length++] = cycle_start;
        return 1;
    }

    if (instr(" :*@!-+?", token[0]) && token[1] == '\0') {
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

    // TODO: apply unary operators here if needed

    // from here on there *will* be an event emitted
    // so check if we are computing an event chain
    if (operator_sp > 0 && operator_stack[operator_sp-1] == '<') {
        cycle_start = cycle_stack[cycle_sp-1];
        last_branch_offset = cycle_stack[cycle_sp-2];
        if (last_branch_offset != cycle_start) {
            output_queue[last_branch_offset] = output_queue_length;
        }
        output_queue[output_queue_length++] = IL_DBCNE;
        cycle_stack[cycle_sp-2] = output_queue_length;
        output_queue[output_queue_length++] = 0;
    }

    if (token[0] == '<' && token[1] == '\0') {
        // fprintf(stderr, "open alternate");
        cycle_stack[cycle_sp++] = instruction_count;
        cycle_stack[cycle_sp++] = event_count;
        cycle_stack[cycle_sp++] = output_queue_length;
        cycle_stack[cycle_sp++] = output_queue_length;
        if (cycle_sp >= CYCLE_STACK_SIZE) {
            error(ERROR_CYCLE_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        output_queue[output_queue_length++] = IL_ALTER;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        operator_stack[operator_sp++] = token[0];
        if (operator_sp >= OPERATOR_STACK_SIZE) {
            error(ERROR_OPERATOR_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        instruction_count = 0;
        event_count = 0;
        return 1;
    }

    if (token[0] == '[' && token[1] == '\0') {
        cycle_stack[cycle_sp++] = instruction_count;
        cycle_stack[cycle_sp++] = event_count;
        cycle_stack[cycle_sp++] = output_queue_length;
        if (cycle_sp >= CYCLE_STACK_SIZE) {
            error(ERROR_CYCLE_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        // emit event
        output_queue[output_queue_length++] = IL_CYCLE;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        if (operator_sp >= OPERATOR_STACK_SIZE) {
            error(ERROR_OPERATOR_STACK_OVERFLOW, 0, token_src_index);
            return -1;
        }
        operator_stack[operator_sp++] = token[0];
        instruction_count = 0;
        event_count = 0;
        return 1;
    }

    /* default: a normal token */
    instruction_count += 1;
    event_count += 1;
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
        frame->speed = 1;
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
    uint16_t time_increment;
    int8_t speed;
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
                switch (event_flags) {
                    case ILF_ADD:
                        event = (event + prior_event) & 0x7f;
                        break;
                    case ILF_SUB:
                        event = (prior_event - event) & 0x7f;
                        break;
                    case IL_OP_ADD:
                    case IL_OP_SUB:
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
            event_flags = event & 0x0F;
            event_type = event & 0xF0;
            if (event_type == IL_CYCLE) {
                // push new cycle frame
                int8_t speed = *(channel_playback_index[i]++);
                int8_t count = *(channel_playback_index[i]++);
                int8_t skip = *(channel_playback_index[i]++);
                CycleFrame *next = frame + 1;
                next->speed = cycle_speed_mul(frame->speed, speed);
                next->count = count;
                next->skip = frame->skip + skip;
                frame = next;

            } else if (event_type == IL_NOTE) {
                // copy last note
                event = channel_note[i];
                if (event_flags) {
                    prior_event = event;
                    continue;
                }
                break;

            } else if (event_type == IL_OP) {
                event_flags = event;

            } else if (event_type == IL_ALTER) {
                // push new cycle frame
                int8_t speed = *(channel_playback_index[i]++);
                int8_t count = *(channel_playback_index[i]++);
                int8_t skip = *(channel_playback_index[i]++);
                uint8_t *index_ptr = channel_playback_index[i]++; 
                if (*index_ptr == count) {
                    *index_ptr = 0;
                }
                next = frame + 1;
                next->speed = cycle_speed_mul(frame->speed, speed);
                if (*index_ptr == 0xff) {
                    // random switch, pick a random branch
                    next->count = randint() % count;
                } else {
                    next->count = (*index_ptr)++;
                }
                next->skip = frame->skip + skip;
                frame = next;

            } else if (event_type == IL_BCNE) {
                // if count > 0, jump to cycle start 
                uint8_t cycle_start = *(channel_playback_index[i]++);
                if (frame->count <= 0) {
                    // POP STACK
                    frame = frame - 1;
                    frame->count--;
                } else if (frame->count > 0) {
                    // jump back to cycle start
                    // BUGBUG: magic number 4 is the offset from the start of the cycle to the event parameter bytes, need to clean this up
                    channel_playback_index[i] = channel_playback_queue[i] + cycle_start + 4;
                }

            } else if (event_type == IL_DBCNE) {
                uint8_t cycle_skip = *(channel_playback_index[i]++);
                if (frame->count != 0) {
                    // consume one event and skip ahead
                    frame->count--;
                    channel_playback_index[i] = channel_playback_queue[i] + cycle_skip;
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
        // normal event
        channel_note[i] = event;
        channel_ticks[i] = 0;
        speed = frame->speed;
        time_increment = (BASE_CPS * BASE_CYCLE_FRACTION);
        if (speed > 0) {
            time_increment = BASE_CPS * BASE_CYCLE_FRACTION / speed;
        } else if (speed < 0) {
            time_increment = BASE_CPS * BASE_CYCLE_FRACTION * (-speed);
        }
        channel_timer[i] += time_increment;
        // TODO: check if still wrapped
        frame->count--;
    }

    return playing_channels;
}
