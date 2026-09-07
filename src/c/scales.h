#ifndef SCALES_H
#define SCALES_H

#include <stdint.h>

#define SCALE_COUNT 6
#define SCALE_SIZE 16

#define scale_t uint8_t
#define octave_t uint8_t
#define pitch_interval_t uint8_t

extern const uint8_t SCALES[SCALE_COUNT][SCALE_SIZE];
extern const uint8_t INV_SCALES[SCALE_COUNT][SCALE_SIZE];
extern const uint8_t SCALE_MODULUS[SCALE_COUNT];
extern const uint8_t SCALE_MAX[SCALE_COUNT];
extern const uint8_t OCTAVE_OF[128];
extern const uint8_t DIV_12[256];
extern const uint8_t MUL_12[16];
extern const uint8_t MOD_3[256];
extern const uint8_t MOD_5[256];
extern const uint8_t MOD_6[256];
extern const uint8_t MOD_7[256];
extern const uint8_t MOD_9[256];
extern const uint8_t MOD_11[256];
extern const uint8_t MOD_12[256];
extern const uint8_t MOD_13[256];
extern const uint8_t MOD_14[256];
extern const uint8_t MOD_15[256];

uint8_t mod(int8_t value, uint8_t modulus);

uint8_t scale_step(scale_t scale, uint8_t val);
pitch_interval_t scale_add(pitch_interval_t a, pitch_interval_t b, uint8_t scale);
pitch_interval_t scale_sub(pitch_interval_t a, pitch_interval_t b, uint8_t scale);
pitch_interval_t scale_add_mod(pitch_interval_t a, pitch_interval_t b, uint8_t scale);
pitch_interval_t scale_sub_mod(pitch_interval_t a, pitch_interval_t b, uint8_t scale);
pitch_interval_t scale_add_octave(pitch_interval_t a, pitch_interval_t b);
pitch_interval_t scale_sub_octave(pitch_interval_t a, pitch_interval_t b);
pitch_interval_t scale_set_octave(pitch_interval_t a, pitch_interval_t b);

pitch_interval_t make_value(octave_t octave, uint8_t degree, uint8_t sharp);
pitch_interval_t pitch_interval_from_event(uint8_t event, scale_t scale, uint8_t key);
uint8_t event_from_pitch_interval(pitch_interval_t val, scale_t scale, uint8_t key);
uint8_t get_octave(pitch_interval_t value);
uint8_t get_degree(pitch_interval_t value);
uint8_t get_sharp(pitch_interval_t value);

#endif /* SCALES_H */
