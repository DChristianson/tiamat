#ifndef SCALES_H
#define SCALES_H

#include <stdint.h>

#define SCALE_COUNT 6
#define SCALE_SIZE 16

extern const uint8_t SCALES[SCALE_COUNT][SCALE_SIZE];
extern const uint8_t INV_SCALES[SCALE_COUNT][SCALE_SIZE];
extern const uint8_t SCALE_MODULUS[SCALE_COUNT];

#endif /* SCALES_H */
