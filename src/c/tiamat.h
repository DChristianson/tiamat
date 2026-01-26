#ifndef TIAMAT_H
#define TIAMAT_H

#include <stdint.h>
#include <stddef.h>

#define MAX_TOKEN_LEN 4
#define MAX_TOKENS 8192
#define MAX_ERROR_LEN 32
#define MAX_CHANNELS 2


const char *token_src;
uint8_t *output_queue;
int output_queue_length;
int output_queue_capacity;
int error_code;

char token[MAX_TOKEN_LEN];
char error[MAX_ERROR_LEN];

uint8_t *channel_playback_queue[MAX_CHANNELS];
uint8_t *channel_playback_index[MAX_CHANNELS];
uint16_t channel_timer[MAX_CHANNELS];

void reset_context(const char *src, uint8_t *out_queue, int out_queue_cap);
int read_token();
uint8_t parse_token();
int compile_token();
    


#endif /* TIAMAT_H */
