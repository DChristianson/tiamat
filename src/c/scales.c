#include "scales.h"

const uint8_t SCALES[SCALE_COUNT][SCALE_SIZE] = {
    {0, 2, 4, 5, 7, 9, 11, 0, 2, 4, 5, 7, 9, 11, 0, 2}, // major
    {0, 2, 3, 5, 7, 8, 10, 0, 2, 3, 5, 7, 8, 10, 0, 2}, // minor
    {0, 2, 4, 6, 7, 9, 11, 0, 2, 4, 6, 7, 9, 11, 0, 2}, // dorian
    {0, 1, 3, 5, 7, 8, 10, 0, 1, 3, 5, 7, 8, 10, 0, 1}, // phrygian
    {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2, 3}, // chromatic
    {0, 2, 4, 5, 7, 9, 11, 12, 0, 2, 4, 5, 7, 9, 11, 12}, // basic programming
};

const uint8_t INV_SCALES[SCALE_COUNT][SCALE_SIZE] = {
    {0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6, 0, 0, 1, 1}, // major
    {0, 0, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6, 0, 0, 1, 2}, // minor
    {0, 0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 0, 0, 1, 1}, // dorian
    {0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6, 0, 1, 1, 2}, // phrygian
    {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2, 3}, // chromatic
    {0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6, 7, 0, 0, 1}, // basic programming
};

const uint8_t SCALE_MODULUS[SCALE_COUNT] = {
    12, // major
    12, // minor
    12, // dorian
    12, // phrygian
    12, // chromatic
    13, // basic programming
};