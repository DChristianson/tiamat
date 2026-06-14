#ifndef TIAMAT_H
#define TIAMAT_H

#include "platform.h"

/* IL code values */
#define IL_CYCLE  0x80
#define IL_NOTE   0x90
#define IL_OP     0xa0
#define IL_ALTER  0xc0
#define IL_DBCNE  0xd0
#define IL_BCNE   0xe0
#define IL_STOP   0xff

/* IL flags */
#define ILF_ADD   0x02
#define ILF_SUB   0x03
#define IL_OP_ADD IL_OP | ILF_ADD
#define IL_OP_SUB IL_OP | ILF_SUB

/* Error codes */
#define ERROR_UNEXPECTED_OPERATOR 1
#define ERROR_CHANNEL_ASSIGNMENT_OUT_OF_BOUNDS 2
#define ERROR_UNSUPPORTED_OPERATOR 3
#define ERROR_CYCLE_STACK_OVERFLOW 4
#define ERROR_OPERATOR_STACK_OVERFLOW 5

#define BASE_CPS 60
#define BASE_CYCLE_FRACTION 0x20


typedef struct __PACKED__ {
    int8_t speed;
    int8_t count;
    int8_t skip;
} CycleFrame;

extern const uint8_t *token_src;
extern uint8_t *output_queue;
extern int output_queue_length;
extern int output_queue_capacity;
extern char token[MAX_TOKEN_LEN];

extern uint8_t error_code;
extern uint8_t error_op;
extern int     error_index;

// test counters
extern uint8_t tc0; 
extern uint8_t tc0_latch; 
extern uint8_t tc1;
extern uint8_t tc1_latch;
extern uint8_t tc2;

extern uint8_t *playback_buffer;
extern uint8_t *channel_playback_queue[MAX_CHANNELS];
extern uint8_t *channel_playback_index[MAX_CHANNELS];

// the activation stack. 
// each channel gets a stack of depth ACTIVATION_STACK_SIZE / MAX_CHANNELS 
// TODO: make 2d array, use index?
extern CycleFrame *channel_cycle_frame[MAX_CHANNELS];
extern CycleFrame cycle_activations[ACTIVATION_STACK_SIZE];

extern uint8_t channel_note[MAX_CHANNELS];
extern uint16_t channel_timer[MAX_CHANNELS];

void init_context(const uint8_t *src, uint8_t *out_queue, uint8_t *play_buf, int queue_cap, int line_length);
void reset_compiler_state();
void swap_code_buffers();    
void reset_playback_state();    
int read_token();
uint8_t parse_token();
int compile_token();
int update_channels();



#endif /* TIAMAT_H */
