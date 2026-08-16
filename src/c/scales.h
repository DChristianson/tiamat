#ifndef SCALES_H
#define SCALES_H

#include <stdint.h>

#define SCALE_COUNT 6
#define SCALE_SIZE 16

extern const uint8_t SCALES[SCALE_COUNT][SCALE_SIZE];
extern const uint8_t INV_SCALES[SCALE_COUNT][SCALE_SIZE];
extern const uint8_t SCALE_MODULUS[SCALE_COUNT];
extern const uint8_t SCALE_STEPS[SCALE_COUNT];
extern const uint8_t OCTAVE_OF[128];
extern const uint8_t DIV_12[256];
extern const uint8_t MUL_12[16];
extern const uint8_t MOD_12[256];
extern const uint8_t MOD_13[256];

uint8_t scale_step(uint8_t scale, uint8_t val);

#endif /* SCALES_H */
