#ifndef TIAMAT_H
#define TIAMAT_H

#include "platform.h"
#include "notes.h"

/* IL code values */
#define IL_CYCLE  0x80
#define IL_RES0   0x90
#define IL_OP     0xa0
#define IL_RES1   0xb0
#define IL_ALTER  0xc0
#define IL_DBCNE  0xd0
#define IL_BCNE   0xe0
#define IL_STOP   0xff

/* default key */
#define ILT_KEY_DEFAULT C_4

/* Event triggers */
#define ILT_NOTE_RANGE_START 0x00
#define ILT_NOTE_RANGE_END 0x54
#define ILT_SAMPLE_RANGE_START 0x55
#define ILT_SAMPLE_RANGE_END 0x64
#define ILT_RELATIVE_NOTE_RANGE_START 0x65
#define ILT_RELATIVE_NOTE_RANGE_END 0x70
#define ILT_RAND 0x71

/* Overlap IL code 0x72 to 0x7 for system variables */
#define ILT_VAR_RANGE_START 0x72
#define ILT_VAR_RANGE_END 0x7a
#define ILT_LAST_NOTE 0x72
#define ILT_KEY 0x73
#define ILT_SCALE 0x74
#define ILT_ADSR 0x75
#define ILT_TUNING 0x76

/* IL codes 0x78 to 0x7f reserved for channel assignments */
#define ILT_CHANNEL_RANGE_START 0x78
#define ILT_CHANNEL_RANGE_END 0x7f

/* IL flags */
#define ILF_ADD   0x02
#define ILF_SUB   0x03
#define ILF_SET   0x04
#define IL_OP_ADD (IL_OP | ILF_ADD)
#define IL_OP_SUB (IL_OP | ILF_SUB)
#define IL_OP_SET (IL_OP | ILF_SET)

/* Error codes */
#define ERROR_UNEXPECTED_OPERATOR 1
#define ERROR_CHANNEL_ASSIGNMENT_OUT_OF_BOUNDS 2
#define ERROR_UNSUPPORTED_OPERATOR 3
#define ERROR_CYCLE_STACK_OVERFLOW 4
#define ERROR_OPERATOR_STACK_OVERFLOW 5

#define BASE_CPS 60
#define BASE_CYCLE_FRACTION 0x20

/* custom typedefs */
#define offset_t uint8_t
#define speed_t uint16_t
#define SPEED_1 0x100

typedef struct __PACKED__ {
    speed_t speed;
    int8_t count;
    uint8_t skip;
} CycleFrame;

extern const uint8_t *token_src;
extern uint8_t *output_queue;
extern int output_queue_length;
extern int output_queue_capacity;
extern char token[MAX_TOKEN_LEN];

extern uint8_t error_code;
extern uint8_t error_op;
extern int     error_index;

extern uint8_t *playback_buffer;
extern uint8_t *channel_playback_queue[MAX_CHANNELS];
extern uint8_t *channel_playback_index[MAX_CHANNELS];

// the activation stack. 
// each channel gets a stack of depth ACTIVATION_STACK_SIZE / MAX_CHANNELS 
// TODO: make 2d array, use index?
extern CycleFrame *channel_cycle_frame[MAX_CHANNELS];
extern CycleFrame cycle_activations[ACTIVATION_STACK_SIZE];

extern uint8_t channel_note[MAX_CHANNELS];
extern uint8_t channel_key[MAX_CHANNELS];
extern uint8_t channel_scale[MAX_CHANNELS];
extern uint8_t channel_adsr[MAX_CHANNELS];
extern uint8_t channel_tuning[MAX_CHANNELS];
extern uint8_t channel_ticks[MAX_CHANNELS];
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
