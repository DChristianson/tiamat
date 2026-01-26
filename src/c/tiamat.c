/*
 * Portable C port of `tokenize` and `compile` from scripts/compile_tiamat.py
 * - tokenize reads from a `uint8_t *src` buffer
 * - compile_tokens consumes the token array and writes a byte stream to `out`
 *
 * Notes:
 * - Uses fixed-size buffers for simplicity and portability to ARM GCC.
 * - IL events are encoded as: 1 byte IL code, then N 32-bit little-endian params.
 */

#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <limits.h>

#include "tiamat.h"

#define OPERATOR_STACK_SIZE 1024
#define CYCLE_STACK_SIZE 64

int8_t operator_stack[OPERATOR_STACK_SIZE];
int operator_sp;
int8_t cycle_stack[CYCLE_STACK_SIZE];
int cycle_sp; 
int8_t event_count = 0;

static const char *OPEN_CLOSE = "<>[]";
static const char *OPERATORS = "@!*+-,|?";
static const char *WHITESPACE = " \r\n\t";
static const char COMMENT_CHAR = ';';
static const char NEWLINE_TOKEN = '\n';

typedef enum { ITEM_TOKEN = 0, ITEM_EVENT = 1 } ItemKind;

typedef struct {
    int8_t il_code;
    int8_t speed;
    int8_t count;
    int8_t skip;
} Cycle;

typedef struct {
    int8_t il_code;
    int8_t offset;
} BCNE;


/* IL code values matching the Python enum */
#define IL_CYCLE 0x80
#define IL_ALTER 0xc0
#define IL_BCNE  0xe0

void reset_context(const char * src, uint8_t *dst, int out_queue_cap) {
    token_src = src;
    output_queue = dst;
    output_queue_length = 0;
    output_queue_capacity = out_queue_cap;
    error_code = 0;
    event_count = 0;
    operator_sp = 0;
    cycle_sp = 0;
}

/* Tokenize: returns length of token read */
int read_token() {

    char c = *token_src++;

    /* comment: skip to end of line */
    if (c == COMMENT_CHAR) {
        do {
            c = *token_src++;
        } while (c != '\n' && c != '\0');
    }

    if (c == 0) {
        token[0] = 0;
        return 0; /* end of input */
    }

    /* open/close characters are standalone tokens */
    if (strchr(OPEN_CLOSE, c)) {
        token[0] = c;
        token[1] = '\0';
        return 1;
    }

    if (strchr(WHITESPACE, c)) {
        do {
            c = *token_src++;
        } while (strchr(WHITESPACE, c));
        --token_src; /* put back last read char */
        token[0] = ' ';
        token[1] = '\0';
        return 1;
    }

    if (strchr(OPERATORS, c)) {
        token[0] = c;
        token[1] = '\0';
        return 1;
    }

    size_t tlen = 0;
    while (c != 0 && !strchr(OPEN_CLOSE, c) && !strchr(WHITESPACE, c) && !strchr(OPERATORS, c)) {
        if (tlen < MAX_TOKEN_LEN - 1) {
            token[tlen++] = c;
        }
        c = *token_src++;
    }
    --token_src;
    token[tlen] = '\0';
    return tlen;
}

static int precedence_of(char op) {
    switch (op) {
        case ' ': return 0;
        case ',': return 0;
        case '+': return 1;
        case '-': return 1;
        case '|': return 1;
        case '?': return 2;
        case '*': return 3;
        case '@': return 4;
        case '!': return 4;
    }
    return -1;
}

/* Helper to parse integer tokens (returns 0 on failure) */
uint8_t parse_token() {
    char c = token[0];
    if (c == '~') {
        return 0;
    }
    if (c >= '0' && c <= '9') {
        long v = strtol(token, NULL, 0);
        return (int8_t)v;
    }
    if (c >= 'a' && c <= 'g') {
        int n;
        switch (c) {
            case 'c': n = 1; break;
            case 'd': n = 3; break;
            case 'e': n = 5; break;
            case 'f': n = 7; break;
            case 'g': n = 8; break;
            case 'a': n = 10; break;
            case 'b': n = 12; break;
        }
        char d = token[1];
        if (d == 's' || d == '#') {
            n += 1;   
            d = token[2];
        }
        int octave = 4; // default octave
        if (d >= '0' && d <= '9') {
            octave = d - '0' - 1;
        }
        n += octave * 12;
        if (n < 1 || n > 84) {
            return 0; // out of range
        }
        return n;
    }
    return 0;
}

static int8_t cycle_speed_div(int8_t speed, int8_t divisor) {
    return (divisor != 0)? speed / divisor : speed;
}

static int8_t cycle_speed_mul(int8_t speed, int8_t multiplier) {
    return (multiplier != 0)? speed * multiplier : speed;
}

static int apply_operator(int8_t op) {
    if (op == ' ') {
        return 0; /* no-op */
    }

    if (op == '@') {
        int8_t multiplier = output_queue[--output_queue_length];
        if (output_queue[output_queue_length-2] == IL_BCNE) {
            int cycle_start = output_queue[output_queue_length-1];
            /* existing cycle, reduce speed */
            Cycle *cycle = (Cycle *)(output_queue + cycle_start);
            cycle->speed = cycle_speed_div(cycle->speed, multiplier);
        } else {
            /* create a new cycle with one event */
            int8_t evt = output_queue[--output_queue_length];
            int cycle_start = output_queue_length;
            output_queue[output_queue_length++] = IL_CYCLE;
            output_queue[output_queue_length++] = cycle_speed_div(1, multiplier);
            output_queue[output_queue_length++] = 1;
            output_queue[output_queue_length++] = 0;
            output_queue[output_queue_length++] = evt;
            output_queue[output_queue_length++] = IL_BCNE;
            output_queue[output_queue_length++] = cycle_start;
        }
        return 1;
    }

    if (op == '!') {
        int8_t multiplier = output_queue[--output_queue_length];
        if (output_queue[output_queue_length-2] == IL_BCNE) {
            int cycle_start = output_queue[output_queue_length-1];
            /* existing cycle, increase count, leave speed */
            Cycle *cycle = (Cycle *)(output_queue + cycle_start);
            cycle->count = cycle->count * multiplier;
        } else {
            /* create a new cycle with one event */
            int8_t evt = output_queue[--output_queue_length];
            int cycle_start = output_queue_length;
            output_queue[output_queue_length++] = IL_CYCLE;
            output_queue[output_queue_length++] = 1;
            output_queue[output_queue_length++] = multiplier;
            output_queue[output_queue_length++] = 0;
            output_queue[output_queue_length++] = evt;
            output_queue[output_queue_length++] = IL_BCNE;
            output_queue[output_queue_length++] = cycle_start;
        }
        return 1;
    }

    if (op == '*') {
        int8_t multiplier = output_queue[--output_queue_length];
        if (output_queue[output_queue_length-2] == IL_BCNE) {
            int cycle_start = output_queue[output_queue_length-1];
            /* existing cycle, increase speed and number of repetitions */
            Cycle *cycle = (Cycle *)(output_queue + cycle_start);
            cycle->speed = cycle_speed_mul(cycle->count, multiplier);
            cycle->count = cycle->count * multiplier;
        } else {
            /* create a new cycle with one event */
            int8_t evt = output_queue[--output_queue_length];
            int cycle_start = output_queue_length;
            output_queue[output_queue_length++] = IL_CYCLE;
            output_queue[output_queue_length++] = multiplier;
            output_queue[output_queue_length++] = multiplier;
            output_queue[output_queue_length++] = 0;
            output_queue[output_queue_length++] = evt;
            output_queue[output_queue_length++] = IL_BCNE;
            output_queue[output_queue_length++] = cycle_start;
        }
        return 1;
    }

    if (op == '?') {
        if (output_queue[output_queue_length-2] == IL_BCNE) {
            int cycle_start = output_queue[output_queue_length-1];
            /* existing cycle, increase speed and number of repetitions */
            Cycle *cycle = (Cycle *)(output_queue + cycle_start);
            cycle->skip = cycle->skip + 1;
        } else {
            /* create a new cycle with one event */
            int8_t evt = output_queue[--output_queue_length];
            int cycle_start = output_queue_length;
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

    // error
    error_code = -1;
    sprintf(error, "Invalid operator: %d", op);
    return -1;
}


int compile_token() {
    if (read_token() == 0) {
        /* after all tokens processed, apply remaining operators */
        while (operator_sp > 0) {
            int8_t op = operator_stack[--operator_sp];
            if (apply_operator(op) < 0) {
                return -1; // error
            } 
        }
        return 0; // end of input
    }
    
    if (token[0] == NEWLINE_TOKEN && token[1] == '\0') {
        // fprintf(stderr, "newline");
        return 1;
    }

    if ((token[0] == '>' || token[0] == ']') && token[1] == '\0') {
        int8_t last_token = 0;
        int8_t open_token = (token[0] == '>') ? '<' : '[';
        while (operator_sp > 0) {
            last_token = operator_stack[--operator_sp];
            if (last_token == open_token) break;
            if (apply_operator(last_token) < 0) {
                return -1;
            }
        }
        if (cycle_sp < 1) return -1; // error
        int cycle_start = cycle_stack[--cycle_sp];
        int prev_event_count = cycle_stack[--cycle_sp];
        // fprintf(stderr, "pop cycle at %d from %d with %d events", output_queue_length, cycle_start, event_count);
        Cycle *cycle = (Cycle *)(output_queue + cycle_start);
        if (token[0] == ']') {
            cycle->speed = event_count;
        }
        cycle->count = event_count;
        event_count = prev_event_count + 1;
        output_queue[output_queue_length++] = IL_BCNE;
        output_queue[output_queue_length++] = cycle_start;
        return 1;
    }

    if (token[0] == '<' && token[1] == '\0') {
        // fprintf(stderr, "open alternate");
        cycle_stack[cycle_sp++] = event_count;
        cycle_stack[cycle_sp++] = output_queue_length;
        output_queue[output_queue_length++] = IL_ALTER;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        operator_stack[operator_sp++] = token[0];
        event_count = 0;
        return 1;
    }

    if (token[0] == '[' && token[1] == '\0') {
        // fprintf(stderr, "open cycle");
        cycle_stack[cycle_sp++] = event_count;
        cycle_stack[cycle_sp++] = output_queue_length;
        output_queue[output_queue_length++] = IL_CYCLE;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        output_queue[output_queue_length++] = 0;
        operator_stack[operator_sp++] = token[0];
        event_count = 0;
        return 1;
    }

    if (strchr(" ,*@!-+|?", token[0]) && token[1] == '\0') {
        // fprintf(stderr, "open operator '%c'", token[0]);
        int pre = precedence_of(token[0]);
        while (operator_sp > 0) {
            char last = operator_stack[operator_sp-1];
            if (strchr(OPEN_CLOSE, last)) break;
            int lastp = precedence_of(last);
            if (lastp >= pre) {
                --operator_sp;
                if (apply_operator(last) < 0) {
                   return -1;
                }
            } else break;
        }
        operator_stack[operator_sp++] = token[0];
        return 1;
    }

    /* default: a normal token */
    event_count += 1;
    output_queue[output_queue_length++] = parse_token();
    return 1;

}

const uint16_t BASE_CYCLE_FRACTION = 256;

void update_channels() {
    for (int i = 0; i < MAX_CHANNELS; i++) {
        if (channel_playback_queue[i] == NULL) {
            continue;
        }
        channel_timer[i] -= BASE_CYCLE_FRACTION;
        if (channel_timer[i] > BASE_CYCLE_FRACTION) {
            continue;
        }
        // time to read next event
        uint8_t event = *channel_playback_index[i]++;
        if (event & 0x80) {
            if (event == IL_CYCLE) {
                int8_t speed = *channel_playback_index[i]++;
                int8_t count = *channel_playback_index[i]++;
                int8_t skip = *channel_playback_index[i]++;
                channel_speed[i] = cycle_speed_mul(channel_speed[i], speed);
                channel_cycle_count[i] = count;
            } else if (event == IL_ALTER) {
                int8_t speed = *channel_playback_index[i]++;
                int8_t count = *channel_playback_index[i]++;
                int8_t skip = *channel_playback_index[i]++;
                channel_timer[i] = speed;
            } else if (event == IL_BCNE) {
                uint8_t cycle_start = *channel_playback_index[i]++;
                // jump back to cycle start
                channel_playback_index[i] = channel_playback_queue[i] + cycle_start;
            }
            continue;
        }
        // normal event
        if (event == 0) {
            // rest
        } else {
            // play note event
        }
        channel_timer[i] = channel_speed[i];
}
