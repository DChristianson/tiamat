#ifndef TIAMAT_H
#define TIAMAT_H

#include "platform.h"
#include "notes.h"
#include "repl.h"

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
#define ILT_NOTE_RANGE_END 0x55
#define ILT_SAMPLE_RANGE_START 0x55
#define ILT_SAMPLE_RANGE_END 0x60
#define ILT_RELATIVE_NOTE_RANGE_START 0x60
#define ILT_RELATIVE_NOTE_RANGE_END 0x70
#define ILT_RELATIVE_NOTE_RANGE_MASK 0x0f

/* IL codes 0x70 to 0x77 are system variables */
#define ILT_VAR_RANGE_START 0x70
#define ILT_VAR_RANGE_END 0x78
#define ILT_RAND_NOTE 0x70
#define ILT_TEMPO 0x70 // tempo= shares the random note's code: ra is read only, tempo write only
#define ILT_LAST_NOTE 0x71
#define ILT_KEY 0x72
#define ILT_SCALE 0x73
#define ILT_ADSR 0x74
#define ILT_TUNING 0x75
#define ILT_INPUT_0 0x76 // read: input 0 
#define ILT_INPUT_1 0x77 // read: input 1

/* IL codes 0x78 to 0x7c reserved for channel assignments */
#define ILT_CHANNEL_RANGE_START 0x78
#define ILT_CHANNEL_RANGE_END 0x7d // exclusive

/* channel controls, the variable range is full */
#define ILT_BEND 0x7d   // pitch bend, +/-2 semitones
#define ILT_FREQ 0x7e   // pitch bend, +/-12 semitones
#define ILT_VOLUME 0x7f

/* IL OP flags */
/* note add/sub */
#define ILF_ADD        0x02
#define IL_OP_ADD      (IL_OP | ILF_ADD)
#define ILF_SUB        0x03
#define IL_OP_SUB      (IL_OP | ILF_SUB)
/* note add/sub, staying in the same octave */
#define ILF_ADD_MOD    0x04
#define IL_OP_ADD_MOD  (IL_OP | ILF_ADD_MOD)
#define ILF_SUB_MOD    0x05
#define IL_OP_SUB_MOD  (IL_OP | ILF_SUB_MOD)
/* semitone add/sub */
#define ILF_ADD_SEMI   0x06
#define IL_OP_ADD_SEMI (IL_OP | ILF_ADD_SEMI)
#define ILF_SUB_SEMI   0x07
#define IL_OP_SUB_SEMI (IL_OP | ILF_SUB_SEMI)
/* octave add/sub */
#define ILF_ADD_OCTAVE 0x08
#define IL_OP_ADD_OCTAVE (IL_OP | ILF_ADD_OCTAVE)
#define ILF_SUB_OCTAVE 0x09
#define IL_OP_SUB_OCTAVE (IL_OP | ILF_SUB_OCTAVE)
/* assign octave */
#define ILF_SET_OCTAVE 0x0a
#define IL_OP_SET_OCTAVE (IL_OP | ILF_SET_OCTAVE)
/* assign value */
#define ILF_SET        0x0b
#define IL_OP_SET      (IL_OP | ILF_SET)
/* pitch bend, +/-2 and +/-12 semitones */
#define ILF_BEND       0x0c
#define IL_OP_BEND     (IL_OP | ILF_BEND)
#define ILF_BEND_WIDE  0x0d
#define IL_OP_BEND_WIDE (IL_OP | ILF_BEND_WIDE)


/*
 * Source token values (keep all lexemes, including 2-char tokens).
 */
#define TOKEN_VAL_OPEN_ALTER       "<"
#define TOKEN_VAL_OPEN_CHOOSE      "<?"
#define TOKEN_VAL_CLOSE_ALTER      ">"
#define TOKEN_VAL_OPEN_CYCLE       "["
#define TOKEN_VAL_CLOSE_CYCLE      "]"

#define TOKEN_VAL_SKIP             "?"
#define TOKEN_VAL_ADD_SEMI         "|+"
#define TOKEN_VAL_SUB_SEMI         "|-"
#define TOKEN_VAL_BEND             "|~"
#define TOKEN_VAL_BEND_WIDE        "||~"
#define TOKEN_VAL_SET_OCTAVE       "^"
#define TOKEN_VAL_ADD_OCTAVE       "^+"
#define TOKEN_VAL_SUB_OCTAVE       "^-"
#define TOKEN_VAL_ADD              "+"
#define TOKEN_VAL_SUB              "-"
#define TOKEN_VAL_OPEN_CHANNEL     ":"
#define TOKEN_VAL_OPEN_ASSIGN      "="
#define TOKEN_VAL_OPEN_STRETCH     "@"
#define TOKEN_VAL_OPEN_MULT        "*"
#define TOKEN_VAL_OPEN_REPEAT      "!"

/*
 * operator codes
 */

// binary and unary operators and whitespace; the end is exclusive
#define TOKEN_CODE_OPERATOR_RANGE_START 0x80
#define TOKEN_CODE_OPERATOR_RANGE_END   0xc0

#define TOKEN_CODE_WHITESPACE      0x80
#define TOKEN_CODE_CHANNEL         0x81
// this may be overly complex/clever, there is purposely a gap in this sequence to allow binary operators to work right
//  the high 4 bits are used to determine operator precedence
//  the low 4 bits match the opcode
//  therefore the low 4 bits of TOKEN_CODE_ASSIGN have to be 0xb
#define TOKEN_CODE_ASSIGN          0x8b

#define TOKEN_CODE_ADD             0x92
#define TOKEN_CODE_SUB             0x93
#define TOKEN_CODE_ADD_MOD         0x94
#define TOKEN_CODE_SUB_MOD         0x95
#define TOKEN_CODE_ADD_SEMI        0x96
#define TOKEN_CODE_SUB_SEMI        0x97
#define TOKEN_CODE_ADD_OCTAVE      0x98
#define TOKEN_CODE_SUB_OCTAVE      0x99
#define TOKEN_CODE_SET_OCTAVE      0x9a
#define TOKEN_CODE_BEND            0x9c
#define TOKEN_CODE_BEND_WIDE       0x9d

#define TOKEN_CODE_SKIP            0xa0

#define TOKEN_CODE_MULTIPLY        0xb0
#define TOKEN_CODE_STRETCH         0xb1
#define TOKEN_CODE_REPEAT          0xb2

#define TOKEN_CODE_OPEN_ALTER      0xf0
#define TOKEN_CODE_CLOSE_ALTER     0xf1
#define TOKEN_CODE_OPEN_CYCLE      0xf2
#define TOKEN_CODE_CLOSE_CYCLE     0xf3
#define TOKEN_CODE_OPEN_CHOOSE     0xf4
#define TOKEN_CODE_EOF             0xff

/* Error codes */
#define ERROR_UNEXPECTED_OPERATOR 1
#define ERROR_CHANNEL_ASSIGNMENT_OUT_OF_BOUNDS 2
#define ERROR_UNSUPPORTED_OPERATOR 3
#define ERROR_CYCLE_STACK_OVERFLOW 4
#define ERROR_OPERATOR_STACK_OVERFLOW 5
#define ERROR_PARSE_TREE_OVERFLOW 6
#define ERROR_UNMATCHED_CLOSE 7
#define ERROR_PROGRAM_TOO_LARGE 8
#define ERROR_NUMBER_OUT_OF_RANGE 9 // a number above 15, a count of 0, or a repeat count above 127
#define ERROR_CHANNEL_USED_TWICE 10 // a second label for a channel; anything before the first label is ch0

/* upper bound on IL bytes a single token can emit (alternator open + branch + wrapped
   skip, or closing operators + IL_STOP); compilation stops this far short of capacity */
#define IL_MAX_TOKEN_BYTES 24

#define BASE_CPS 60
#define BASE_CYCLE_FRACTION 0x20
/* tempo= 1..15 scales the clock; 8 plays a top-level step in BASE_CPS frames */
#define TEMPO_DEFAULT 8
#define TEMPO_CLOCK_STEP (BASE_CYCLE_FRACTION / TEMPO_DEFAULT)

/* custom typedefs */
#define token_code_t uint8_t
#define offset_t uint16_t
#define speed_t uint16_t
#define SPEED_1 0x100

typedef struct __PACKED__ {
    speed_t speed;
    int8_t count;
    uint8_t skip;
    Cursor source_pos;
    // the outer vol, bend and freq settings, restored when the cycle closes
    uint8_t outer_volume; // or SETTINGS_UNSCOPED
    uint8_t outer_bend;
    uint8_t outer_freq;
} CycleActivation;
// alternators do not scope settings, never a setting (they are event codes or 0)
#define SETTINGS_UNSCOPED 0xff

extern const uint8_t *token_src;
extern uint8_t *output_queue;
extern offset_t output_queue_length;
extern offset_t output_queue_capacity;
extern char token[MAX_TOKEN_LEN];

extern uint8_t error_code;
extern uint8_t error_op;
extern offset_t error_index;

extern uint8_t *playback_buffer;
extern uint8_t *channel_playback_queue[MAX_CHANNELS];
extern uint8_t *channel_playback_index[MAX_CHANNELS];
extern Cursor channel_playback_cursor[MAX_CHANNELS];

// the cycle activation stack. 
// each channel gets a stack of depth ACTIVATION_STACK_SIZE / MAX_CHANNELS 
extern CycleActivation *channel_cycle_frame[MAX_CHANNELS];
extern CycleActivation cycle_activations[ACTIVATION_STACK_SIZE];

extern uint8_t channel_note[MAX_CHANNELS];
extern uint8_t channel_last_note[MAX_CHANNELS];
extern uint8_t channel_key[MAX_CHANNELS];
extern uint8_t channel_scale[MAX_CHANNELS];
extern uint8_t channel_adsr[MAX_CHANNELS];
extern uint8_t channel_tuning[MAX_CHANNELS];
extern uint8_t channel_ticks[MAX_CHANNELS];
// Envelope stretch for long notes: the driver plays the first ADSR_ATTACK_TICKS
// envelope steps one per frame, then advances the decay steps once every
// 2^channel_decay_shift frames, so a long note's decay spans the whole note.
// ADSR_DECAY_TICKS is the number of decay steps before the envelope reaches 0.
#define ADSR_ATTACK_TICKS 4
#define ADSR_DECAY_TICKS 12
// adsr= values: decay, or hold the first decay step until the note ends
#define ADSR_DECAY 0
#define ADSR_SUSTAIN 1
// decay shift that never advances the decay (ticks stop at 255)
#define ADSR_SUSTAIN_SHIFT 8
extern uint8_t channel_decay_shift[MAX_CHANNELS];
extern uint16_t channel_timer[MAX_CHANNELS];
extern Cursor channel_start_cursor[MAX_CHANNELS];

extern uint16_t global_clock;
extern uint8_t global_tempo_step;
extern uint8_t global_inputs[2]; // hardware inputs
#define INPUT_CENTER 16 // paddle reading for no bend, inputs are 0..31

// Computed by update_controls for the audio drivers.
// Bend is in 1/8 semitones, -112..105 (bend and freq added), and only applies to pitched notes.
#define BEND_STEPS 8
#define BEND_WIDE_FACTOR 6
#define VOLUME_MAX 15
extern int8_t channel_bend[MAX_CHANNELS];
extern uint8_t channel_volume[MAX_CHANNELS]; // 0..VOLUME_MAX

void init_context(const uint8_t *src, uint8_t *out_queue, uint8_t *play_buf, uint8_t *src_index, offset_t queue_cap, offset_t line_length);
void reset_compiler_state(void);
void swap_code_buffers(void);    
void reset_playback_state(void);    
int8_t read_token(void);
uint8_t parse_token(void);
int8_t compile_token(void);
int8_t update_channels(void);
void update_controls(void); // once per frame, after update_channels and before update_audio

#endif /* TIAMAT_H */
