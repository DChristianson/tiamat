
#include <stdint.h>

#include "vcsLib.h"
#include "tiamat.h"
#include "audio_driver.h"

/* Converted from _tunings.asm: SCALE_AUDCX_TIUNA */
const uint8_t SCALE_AUDCX_TIUNA[] = {
    6, // C_1 (0)
    6, // C#1 (1)
    6, // D_1 (2)
    6, // D#1 (3)
    6, // E_1 (4)
    6, // F_1 (5)
    6, // F#1 (6)
    6, // G_1 (7)
    6, // G#1 (8)
    6, // A_1 (9)
    6, // A#1 (10)
    6, // B_1 (11)
    6, // C_2 (12)
    6, // C#2 (13)
    6, // D_2 (14)
    6, // D#2 (15)
    6, // E_2 (16)
    6, // F_2 (17)
    6, // F#2 (18)
    6, // G_2 (19)
    6, // G#2 (20)
    6, // A_2 (21)
    6, // A#2 (22)
    6, // B_2 (23)
    6, // C_3 (24)
    6, // C#3 (25)
    6, // D_3 (26)
    6, // D#3 (27)
    12, // E_3 (28)
    12, // F_3 (29)
    12, // F#3 (30)
    12, // G_3 (31)
    12, // G#3 (32)
    12, // A_3 (33)
    12, // A#3 (34)
    12, // B_3 (35)
    12, // C_4 (36)
    12, // C#4 (37)
    12, // D_4 (38)
    12, // D#4 (39)
    12, // E_4 (40)
    12, // F_4 (41)
    12, // F#4 (42)
    12, // G_4 (43)
    12, // G#4 (44)
    12, // A_4 (45)
    12, // A#4 (46)
    4, // B_4 (47)
    4, // C_5 (48)
    4, // C#5 (49)
    4, // D_5 (50)
    4, // D#5 (51)
    4, // E_5 (52)
    4, // F_5 (53)
    4, // F#5 (54)
    4, // G_5 (55)
    4, // G#5 (56)
    4, // A_5 (57)
    4, // A#5 (58)
    4, // B_5 (59)
    4, // C_6 (60)
    4, // C#6 (61)
    4, // D_6 (62)
    4, // D#6 (63)
    4, // E_6 (64)
    4, // F_6 (65)
    4, // F#6 (66)
    4, // G_6 (67)
    4, // G#6 (68)
    4, // A_6 (69)
    4, // A#6 (70)
    4, // B_6 (71)
    4, // C_7 (72)
    4, // C#7 (73)
    4, // D_7 (74)
    4, // D#7 (75)
    4, // E_7 (76)
    4, // F_7 (77)
    4, // F#7 (78)
    4, // G_7 (79)
    4, // G#7 (80)
    4, // A_7 (81)
    4, // A#7 (82)
    4, // B_7 (83)
    15, // KICK
    8,  // HIHAT
    8   //  SNARE
};

/* Converted from _tunings.asm: SCALE_AUDFX_TIUNA */
const uint8_t SCALE_AUDFX_TIUNA[] = {
    29, // C_1 (0)
    28, // C#1 (1)
    26, // D_1 (2)
    25, // D#1 (3)
    23, // E_1 (4)
    22, // F_1 (5)
    20, // F#1 (6)
    19, // G_1 (7)
    18, // G#1 (8)
    17, // A_1 (9)
    16, // A#1 (10)
    15, // B_1 (11)
    14, // C_2 (12)
    13, // C#2 (13)
    12, // D_2 (14)
    12, // D#2 (15)
    11, // E_2 (16)
    10, // F_2 (17)
    9, // F#2 (18)
    9, // G_2 (19)
    8, // G#2 (20)
    8, // A_2 (21)
    7, // A#2 (22)
    7, // B_2 (23)
    6, // C_3 (24)
    6, // C#3 (25)
    5, // D_3 (26)
    5, // D#3 (27)
    30, // E_3 (28)
    28, // F_3 (29)
    27, // F#3 (30)
    25, // G_3 (31)
    24, // G#3 (32)
    22, // A_3 (33)
    21, // A#3 (34)
    20, // B_3 (35)
    19, // C_4 (36)
    17, // C#4 (37)
    16, // D_4 (38)
    15, // D#4 (39)
    14, // E_4 (40)
    13, // F_4 (41)
    13, // F#4 (42)
    12, // G_4 (43)
    11, // G#4 (44)
    10, // A_4 (45)
    10, // A#4 (46)
    30, // B_4 (47)
    29, // C_5 (48)
    27, // C#5 (49)
    25, // D_5 (50)
    24, // D#5 (51)
    22, // E_5 (52)
    21, // F_5 (53)
    20, // F#5 (54)
    19, // G_5 (55)
    17, // G#5 (56)
    16, // A_5 (57)
    15, // A#5 (58)
    14, // B_5 (59)
    14, // C_6 (60)
    13, // C#6 (61)
    12, // D_6 (62)
    11, // D#6 (63)
    10, // E_6 (64)
    10, // F_6 (65)
    9, // F#6 (66)
    9, // G_6 (67)
    8, // G#6 (68)
    7, // A_6 (69)
    7, // A#6 (70)
    6, // B_6 (71)
    6, // C_7 (72)
    6, // C#7 (73)
    5, // D_7 (74)
    5, // D#7 (75)
    4, // E_7 (76)
    4, // F_7 (77)
    4, // F#7 (78)
    4, // G_7 (79)
    3, // G#7 (80)
    3, // A_7 (81)
    3, // A#7 (82)
    2, // B_7 (83)
    30, // kick
    0, // hihat
    8  // snare
};

/* Converted from _tunings.asm: SCALE_FRAQ_TIUNA */
const uint8_t SCALE_FRAQ_TIUNA[] = {
    248, // C_1 (0)
    59, // C#1 (1)
    151, // D_1 (2)
    11, // D#1 (3)
    149, // E_1 (4)
    51, // F_1 (5)
    230, // F#1 (6)
    171, // G_1 (7)
    130, // G#1 (8)
    106, // A_1 (9)
    97, // A#1 (10)
    104, // B_1 (11)
    124, // C_2 (12)
    157, // C#2 (13)
    203, // D_2 (14)
    5, // D#2 (15)
    74, // E_2 (16)
    153, // F_2 (17)
    243, // F#2 (18)
    85, // G_2 (19)
    193, // G#2 (20)
    53, // A_2 (21)
    176, // A#2 (22)
    52, // B_2 (23)
    190, // C_3 (24)
    78, // C#3 (25)
    229, // D_3 (26)
    130, // D#3 (27)
    192, // E_3 (28)
    248, // F_3 (29)
    73, // F#3 (30)
    179, // G_3 (31)
    51, // G#3 (32)
    201, // A_3 (33)
    115, // A#3 (34)
    49, // B_3 (35)
    0, // C_4 (36)
    225, // C#4 (37)
    210, // D_4 (38)
    209, // D#4 (39)
    224, // E_4 (40)
    252, // F_4 (41)
    36, // F#4 (42)
    89, // G_4 (43)
    153, // G#4 (44)
    228, // A_4 (45)
    57, // A#4 (46)
    201, // B_4 (47)
    1, // C_5 (48)
    81, // C#5 (49)
    187, // D_5 (50)
    58, // D#5 (51)
    208, // E_5 (52)
    122, // F_5 (53)
    55, // F#5 (54)
    6, // G_5 (55)
    230, // G#5 (56)
    215, // A_5 (57)
    214, // A#5 (58)
    228, // B_5 (59)
    0, // C_6 (60)
    40, // C#6 (61)
    93, // D_6 (62)
    157, // D#6 (63)
    232, // E_6 (64)
    61, // F_6 (65)
    155, // F#6 (66)
    3, // G_6 (67)
    115, // G#6 (68)
    235, // A_6 (69)
    107, // A#6 (70)
    242, // B_6 (71)
    128, // C_7 (72)
    20, // C#7 (73)
    174, // D_7 (74)
    78, // D#7 (75)
    244, // E_7 (76)
    158, // F_7 (77)
    77, // F#7 (78)
    1, // G_7 (79)
    185, // G#7 (80)
    117, // A_7 (81)
    53, // A#7 (82)
    249, // B_7 (83)
    0, // kick
    0, // hihat
    0  // snare
};

/* Percussion samples, converted from src/a78/audio_driver.s. Per frame, each
 * sample has an AUDF value (0xff terminates) and an AUDC/AUDV byte (AUDC in the
 * high nibble, AUDV in the low nibble). Indexed by note - ILT_SAMPLE_RANGE_START. */
const uint8_t SAMPLE_OFFSET_TABLE[] = {0, 14, 27, 40, 84, 136, 170, 182, 210};

const uint8_t SAMPLE_FX_TABLE[] = {
    // KICK (0)
    0x1b, 0x0f, 0x07, 0x0f, 0x0f, 0x0f, 0x07, 0x0f,
    0x1b, 0x0f, 0x0f, 0x07, 0x0f, 0xff,
    // HIHAT (14)
    0x0a, 0x12, 0x09, 0x11, 0x08, 0x10, 0x07, 0x0f,
    0x06, 0x0e, 0x05, 0x0d, 0xff,
    // SNARE (27)
    0x07, 0x07, 0x07, 0x09, 0x0c, 0x09, 0x0c, 0x09,
    0x0d, 0x0e, 0x09, 0x09, 0xff,
    // DHA (40)
    0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x12,
    0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x12,
    0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f,
    0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f,
    0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f,
    0x0f, 0x0f, 0x0f, 0xff,
    // DHIN (84)
    0x03, 0x0a, 0x0f, 0x0f, 0x12, 0x0f, 0x0f, 0x0f,
    0x0f, 0x0a, 0x12, 0x0a, 0x0a, 0x12, 0x12, 0x12,
    0x12, 0x12, 0x12, 0x12, 0x12, 0x12, 0x12, 0x0f,
    0x12, 0x12, 0x0f, 0x12, 0x12, 0x0f, 0x12, 0x12,
    0x0f, 0x12, 0x12, 0x0f, 0x12, 0x12, 0x0f, 0x0f,
    0x12, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f,
    0x0f, 0x0f, 0x1e, 0xff,
    // NA (136)
    0x12, 0x12, 0x1e, 0x12, 0x12, 0x0f, 0x12, 0x12,
    0x12, 0x12, 0x12, 0x12, 0x12, 0x12, 0x12, 0x12,
    0x12, 0x12, 0x12, 0x12, 0x12, 0x12, 0x12, 0x12,
    0x12, 0x0f, 0x0f, 0x12, 0x0f, 0x0f, 0x12, 0x0f,
    0x1e, 0xff,
    // TI (170)
    0x1b, 0x17, 0x1e, 0x1e, 0x1e, 0x1e, 0x1e, 0x0f,
    0x1e, 0x1e, 0x1e, 0xff,
    // TUN (182)
    0x04, 0x16, 0x10, 0x10, 0x10, 0x12, 0x10, 0x10,
    0x10, 0x10, 0x0a, 0x10, 0x10, 0x10, 0x10, 0x1c,
    0x10, 0x10, 0x10, 0x10, 0x17, 0x10, 0x10, 0x10,
    0x10, 0x10, 0x10, 0xff,
    // TE (210)
    0x14, 0x1f, 0xff,
};

const uint8_t SAMPLE_CXVX_TABLE[] = {
    // KICK (0)
    0xcf, 0x6c, 0x6e, 0x6f, 0x6f, 0x6f, 0x66, 0x6f,
    0xc4, 0x65, 0x66, 0x61, 0x63, 0xff,
    // HIHAT (14)
    0x84, 0x86, 0x88, 0x88, 0x8a, 0x8a, 0x8a, 0x8a,
    0x88, 0x86, 0x84, 0x82, 0xff,
    // SNARE (27)
    0x84, 0x86, 0x88, 0x88, 0x8a, 0x8a, 0x8a, 0x8a,
    0x88, 0x86, 0x84, 0x82, 0xff,
    // DHA (40)
    0x6b, 0x6f, 0x6f, 0x6f, 0x6f, 0x6f, 0x6f, 0xc4,
    0x6f, 0x6f, 0x6d, 0x65, 0x6f, 0x6f, 0x6e, 0xc1,
    0x6c, 0x6f, 0x6c, 0x61, 0x68, 0x6d, 0x6c, 0x66,
    0x63, 0x69, 0x69, 0x64, 0x62, 0x68, 0x68, 0x64,
    0x60, 0x64, 0x65, 0x62, 0x62, 0x65, 0x65, 0x62,
    0x61, 0x63, 0x62, 0xff,
    // DHIN (84)
    0x6f, 0x6f, 0x6f, 0x6f, 0xcf, 0x6f, 0x6f, 0x6f,
    0x6f, 0x6f, 0xcf, 0x6b, 0x69, 0xcf, 0xc6, 0xc8,
    0xcd, 0xc3, 0xc7, 0xca, 0xc2, 0xc6, 0xc7, 0x61,
    0xc5, 0xc5, 0x61, 0xc4, 0xc4, 0x61, 0xc3, 0xc3,
    0x61, 0xc2, 0xc2, 0x61, 0xc1, 0xc2, 0x61, 0x61,
    0xc2, 0x61, 0x61, 0x61, 0x61, 0x61, 0x61, 0x61,
    0x61, 0x61, 0x61, 0xff,
    // NA (136)
    0xcf, 0xcf, 0x6b, 0xcf, 0xcf, 0x65, 0xcf, 0xcf,
    0xc5, 0xcf, 0xcf, 0xc9, 0xcf, 0xca, 0xc8, 0xcf,
    0xc7, 0xc8, 0xcd, 0xc4, 0xc6, 0xc9, 0xc3, 0xc5,
    0xc7, 0x64, 0x64, 0xc5, 0x64, 0x63, 0xc4, 0x63,
    0x61, 0xff,
    // TI (170)
    0xcf, 0xcf, 0x63, 0x6a, 0x6c, 0x6a, 0x66, 0x60,
    0x63, 0x65, 0x61, 0xff,
    // TUN (182)
    0x7f, 0x1f, 0xcf, 0xcf, 0xcf, 0xcf, 0xcf, 0xcf,
    0xcf, 0xcf, 0xff, 0xcf, 0xcf, 0xcf, 0xcf, 0x7d,
    0xcd, 0xcd, 0xcd, 0xc6, 0x76, 0xc6, 0xc6, 0xc6,
    0xc6, 0xc6, 0xc6, 0xff,
    // TE (210)
    0xcf, 0x1f, 0xff,
};

#define SAMPLE_COUNT (sizeof(SAMPLE_OFFSET_TABLE) / sizeof(SAMPLE_OFFSET_TABLE[0]))

/* Envelope: the first ADSR_ATTACK_TICKS entries are the attack, the next
 * ADSR_DECAY_TICKS the decay down to 0 (keep in sync with tiamat.h and the
 * 7800 driver). */
const uint8_t BASIC_ADSR[] = {
    5, 10, 15, 15, 15, 12, 12, 12, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0
};
#define ADSR_LAST (sizeof(BASIC_ADSR) - 1)

/* Shadow TIA state, computed by update_audio() during overblank and written
 * to the TIA by write_audio()/audio_dither() (see audio_driver.h). */
uint8_t audio_control[MAX_CHANNELS]; // AUDC
uint8_t audio_volume[MAX_CHANNELS];  // AUDV
uint8_t audio_freq[MAX_CHANNELS];    // base AUDF value
uint8_t audio_fraq[MAX_CHANNELS];    // fractional part added each dither step
uint8_t audio_accum[MAX_CHANNELS];   // fractional accumulator
uint8_t audio_steps[AUDIO_STEPS][MAX_CHANNELS]; // AUDF value for each dither step

/* Envelope index for a note: the attack steps play one per frame; the decay
 * steps advance once every 2^decay_shift frames so long notes decay over their
 * whole length. Clamped to the last table entry. */
static uint8_t adsr_index(uint8_t ticks, uint8_t decay_shift) {
    if (ticks < ADSR_ATTACK_TICKS) {
        return ticks;
    }
    uint16_t index = ADSR_ATTACK_TICKS + ((ticks - ADSR_ATTACK_TICKS) >> decay_shift);
    return index > ADSR_LAST ? ADSR_LAST : (uint8_t)index;
}

#define NOTE_LAST (ILT_SAMPLE_RANGE_START - 1)

/* Apply the channel volume of 0..15 to a level, full volume leaves it alone. */
static uint8_t scale_volume(uint8_t ch, uint8_t level) {
    return (level * (channel_volume[ch] + 1)) >> 4;
}

/* Period of a note in 1/256ths of an AUDF step, bent by 1/8 semitones. Moves *note
 * to the semitone below the target, then interpolates towards the next one. The
 * semitone step comes from the note's own period (1 - 2^(-1/12) of the divider, which
 * is AUDF + 1), as the next table entry may use another waveform. Same arithmetic as
 * the 7800 driver. */
static uint16_t bend_period(uint8_t *note, int8_t bend) {
    int target = *note + (bend >> 3);
    uint8_t k = bend & 7;
    if (target < 1) {
        target = 1;
        k = 0;
    } else if (target > NOTE_LAST) {
        target = NOTE_LAST;
        k = 0;
    }
    *note = target;
    uint16_t period = (SCALE_AUDFX_TIUNA[target - 1] << 8) + SCALE_FRAQ_TIUNA[target - 1];
    uint16_t delta = ((uint32_t)(period + 256) * 3678) >> 16;
    return period - ((delta * k) >> 3);
}

/* Compute each channel's state for the upcoming frame into the shadow
 * registers. Touches no 6502 bus, so it must run during overblank: doing this
 * work between bus writes leaves the ARM late to feed the 6502. */
void update_audio(void) {
    for (uint8_t ch = 0; ch < MAX_CHANNELS; ch++) {
        uint8_t note = channel_note[ch];
        audio_volume[ch] = 0;

        if (note == 0) {
            continue; // rest
        }

        if (note >= ILT_SAMPLE_RANGE_START) {
            uint8_t sample = note - ILT_SAMPLE_RANGE_START;
            if (sample >= SAMPLE_COUNT) {
                continue;
            }
            uint16_t i = SAMPLE_OFFSET_TABLE[sample] + channel_ticks[ch];
            uint8_t fx = SAMPLE_FX_TABLE[i];
            if (fx == 0xff) {
                continue; // end of sample: hold silent on the terminator
            }
            uint8_t cxvx = SAMPLE_CXVX_TABLE[i];
            audio_freq[ch] = fx;
            audio_fraq[ch] = 0;
            audio_accum[ch] = 0;
            audio_control[ch] = cxvx >> 4;
            audio_volume[ch] = scale_volume(ch, cxvx & 0x0f);
            channel_ticks[ch]++;
        } else {
            uint16_t period = bend_period(&note, channel_bend[ch]);
            audio_control[ch] = SCALE_AUDCX_TIUNA[note - 1];
            if (channel_tuning[ch]) {
                // flat tuning: round to the nearest integer frequency
                audio_freq[ch] = (period + 128) >> 8;
                audio_fraq[ch] = 0;
                audio_accum[ch] = 0;
            } else {
                // ring tuning: dither between AUDF and AUDF + 1 through the
                // frame, so the average lands on the fractional frequency
                audio_freq[ch] = period >> 8;
                audio_fraq[ch] = period & 0xff;
            }
            audio_volume[ch] = scale_volume(ch, BASIC_ADSR[adsr_index(channel_ticks[ch], channel_decay_shift[ch])]);
            if (channel_ticks[ch] != 255) {
                channel_ticks[ch]++; // hold at 255 rather than wrap
            }
        }
    }

    // precompute this frame's dither steps: add the fractional part to the
    // accumulator each step and use AUDF + 1 on a carry
    for (uint8_t ch = 0; ch < MAX_CHANNELS; ch++) {
        uint8_t accum = audio_accum[ch];
        uint8_t fraq = audio_fraq[ch];
        uint8_t freq = audio_freq[ch];
        for (uint8_t step = 0; step < AUDIO_STEPS; step++) {
            uint8_t next = accum + fraq;
            audio_steps[step][ch] = freq + (next < accum ? 1 : 0);
            accum = next;
        }
        audio_accum[ch] = accum;
    }
}

/* Silence both channels (shadow state only; written by write_audio()). */
void clear_audio(void) {
    audio_volume[0] = 0;
    audio_volume[1] = 0;
}
