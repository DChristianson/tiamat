#include "scales.h"
#include "tiamat.h"

#define OCTAVE_1 12
#define OCTAVE_2 24
#define MAX_NOTE_PITCH_INTERVAL 0xf6
#define MIN_NOTE_PITCH_INTERVAL 0x20

const uint8_t SCALES[SCALE_COUNT][SCALE_SIZE] = {
    {0, 2, 4, 5, 7, 9, 11, OCTAVE_1 + 0, OCTAVE_1 + 2, OCTAVE_1 + 4, OCTAVE_1 + 5, OCTAVE_1 + 7, OCTAVE_1 + 9, OCTAVE_1 + 11, OCTAVE_2 + 0, OCTAVE_2 + 2}, // major
    {0, 2, 3, 5, 7, 8, 10, OCTAVE_1 + 0, OCTAVE_1 + 2, OCTAVE_1 + 3, OCTAVE_1 + 5, OCTAVE_1 + 7, OCTAVE_1 + 8, OCTAVE_1 + 10, OCTAVE_2 + 0, OCTAVE_2 + 2}, // minor
    {0, 2, 3, 5, 7, 9, 10, OCTAVE_1 + 0, OCTAVE_1 + 2, OCTAVE_1 + 3, OCTAVE_1 + 5, OCTAVE_1 + 7, OCTAVE_1 + 9, OCTAVE_1 + 10, OCTAVE_2 + 0, OCTAVE_2 + 2}, // dorian
    {0, 1, 3, 5, 7, 8, 10, OCTAVE_1 + 0, OCTAVE_1 + 1, OCTAVE_1 + 3, OCTAVE_1 + 5, OCTAVE_1 + 7, OCTAVE_1 + 8, OCTAVE_1 + 10, OCTAVE_2 + 0, OCTAVE_2 + 1}, // phrygian
    {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, OCTAVE_1 + 0, OCTAVE_1 + 1, OCTAVE_1 + 2, OCTAVE_1 + 3}, // chromatic
    {0, 2, 4, 5, 7, 9, 11, OCTAVE_1 + 0, OCTAVE_1 + 2, OCTAVE_1 + 4, OCTAVE_1 + 5, OCTAVE_1 + 7, OCTAVE_1 + 9, OCTAVE_1 + 11, OCTAVE_2 + 0, OCTAVE_2 + 2}, // basic programming
};

const uint8_t INV_SCALES[SCALE_COUNT][SCALE_SIZE] = {
    {0,  1,  2,  3,  4,  6,  7,  8,  9, 10, 11, 12, 46, 47, 48, 49}, // major
    {0,  1,  2,  4,  5,  6,  7,  8, 10, 11, 12, 13, 46, 47, 48, 50}, // minor
    {0,  1,  2,  4,  5,  6,  7,  8,  9, 10, 12, 13, 46, 47, 48, 50}, // dorian
    {0,  2,  3,  4,  5,  6,  7,  8, 10, 11, 12, 13, 46, 48, 49, 50}, // phrygian
    {0,  2,  4,  6,  8, 10, 12, 14, 16, 18, 20, 22, 56, 58, 60, 62}, // chromatic
    {0,  1,  2,  3,  4,  6,  7,  8,  9, 10, 11, 12, 46, 47, 48, 49}, // basic programming
};

const uint8_t OCTAVE_OF[128] = {
    0, 
    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
    2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
    3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
    4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
    5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5,
    6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
    7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0
};

const uint8_t DIV_12[256] = {
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
    2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
    3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
    4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
    5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5,
    6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
    7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
    8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8,
    9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9,
    10, 10, 10, 10, 10, 10, 10, 10,
    -11, -11, -11, -11, -11, -11, -11, -11,
    -10, -10, -10, -10, -10, -10, -10, -10, -10, -10, -10, -10,
    -9, -9, -9, -9, -9, -9, -9, -9, -9, -9, -9, -9,
    -8, -8, -8, -8, -8, -8, -8, -8, -8, -8, -8, -8,
    -7, -7, -7, -7, -7, -7, -7, -7, -7, -7, -7, -7,
    -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6,
    -5, -5, -5, -5, -5, -5, -5, -5, -5, -5, -5, -5,
    -4, -4, -4, -4, -4, -4, -4, -4, -4, -4, -4, -4,
    -3, -3, -3, -3, -3, -3, -3, -3, -3, -3, -3, -3,
    -2, -2, -2, -2, -2, -2, -2, -2, -2, -2, -2, -2,
    -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
};

const uint8_t MUL_12[16] = {
    0, 12, 24, 36, 48, 60, 72, 84,
    -96, -84, -72, -60, -48, -36, -24, -12 
};

const uint8_t SCALE_MODULUS[SCALE_COUNT] = {
    7, // major
    7, // minor
    7, // dorian
    7, // phrygian
    12, // chromatic
    8, // basic programming
};

const uint8_t MOD_7[256] = {
    0, 1, 2, 3, 4, 5, 6, 
    0, 1, 2, 3, 4, 5, 6, 
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6, 
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6, 
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1,
    5, 6,
    0, 1, 2, 3, 4, 5, 6, 
    0, 1, 2, 3, 4, 5, 6, 
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6, 
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6, 
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
    0, 1, 2, 3, 4, 5, 6,
};

const uint8_t MOD_12[256] = {
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7,
    4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
};

const uint8_t MOD_13[256] = {
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
};

uint8_t scale_step(uint8_t scale, uint8_t val) {
    if (scale >= SCALE_COUNT) {
        return 0;
    }
    if (SCALE_MODULUS[scale] == 8) {
        return val & 0x07;
    }
    if (SCALE_MODULUS[scale] == 7) {
        return MOD_7[val];
    }
    if (SCALE_MODULUS[scale] == 12) {
        return MOD_12[val];
    }
    return 0;
}


pitch_interval_t scale_add(pitch_interval_t a, pitch_interval_t b, uint8_t scale) {
    uint8_t modulus;
    pitch_interval_t value;
    pitch_interval_t x, y;
    value = a | b;
    value = value & 0xe1;
    x = get_degree(a);
    y = get_degree(b);
    x = (x + y);
    modulus = SCALE_MODULUS[scale];
    while (x >= modulus) {
        value = value + 0x20;
        if (value < 0x20) {
            return MAX_NOTE_PITCH_INTERVAL;
        }
        x = x - modulus;
    }
    x = x << 1;
    value = value + x;
    return value;

}

pitch_interval_t scale_sub(pitch_interval_t a, pitch_interval_t b, uint8_t scale) {
    uint8_t modulus;
    pitch_interval_t value;
    pitch_interval_t x, y;
    value = a | b;
    value = value & 0xe1;
    x = get_degree(a);
    y = get_degree(b);
    modulus = SCALE_MODULUS[scale];
    while (x < y) {
        value = value - 0x20;
        if (value < 0x20) {
            return MIN_NOTE_PITCH_INTERVAL;
        }
        x = x + modulus;
    }
    x = (x - y);
    x = x << 1;
    value = value + x;
    return value;
}

pitch_interval_t scale_add_mod(pitch_interval_t a, pitch_interval_t b, uint8_t scale) {
    uint8_t modulus;
    pitch_interval_t value;
    pitch_interval_t x, y;
    x = get_degree(a);
    y = get_degree(b);
    x = (x + y);
    modulus = SCALE_MODULUS[scale];
    if (modulus == 8) {
        x = x & 0x07;
    } else if (modulus == 7) {
        x = MOD_7[x];
    } else if (modulus == 12) {
        x = MOD_12[x];
    }
    x = x << 1;
    value = a | b;
    value = value & 0xe1;
    value = value + x;
    return value;
}

pitch_interval_t scale_sub_mod(pitch_interval_t a, pitch_interval_t b, uint8_t scale) {
    uint8_t modulus;
    pitch_interval_t value;
    pitch_interval_t x, y;
    x = get_degree(a);
    y = get_degree(b);
    x = (x - y);
    modulus = SCALE_MODULUS[scale];
    if (modulus == 8) {
        x = x & 0x07;
    } else if (modulus == 7) {
        x = MOD_7[x];
    } else if (modulus == 12) {
        x =  MOD_12[x];
    }
    x = x << 1;
    value = a | b;
    value = value & 0xe1;
    value = value + x;
    return value;
}

pitch_interval_t scale_add_octave(pitch_interval_t a, pitch_interval_t b) {
    b = b & 0x0e;
    b = b << 4;
    a = a + b;
    return a;
}

pitch_interval_t scale_sub_octave(pitch_interval_t a, pitch_interval_t b) {
    b = b & 0x0e;
    b = b << 4;
    if (a < b) {
        a = a & 0x1f;
        a = a | 0x20;
        return a;
    }
    a = a - b;
    return a;

}

pitch_interval_t scale_set_octave(pitch_interval_t a, pitch_interval_t b) {
    b = b & 0x0e;
    b = b << 4;
    a = a & 0x1f;
    a = a | b;
    return a;
}

pitch_interval_t make_value(uint8_t octave, uint8_t degree, uint8_t sharp)
{
    return (uint8_t)(
        ((octave & 7) << 5) |
        ((degree & 15) << 1) |
        (sharp & 1)
    );
}

pitch_interval_t pitch_interval_from_event(uint8_t event, scale_t scale, uint8_t key)
{
    uint8_t octave;
    if (event >= ILT_RELATIVE_NOTE_RANGE_START && event < ILT_RELATIVE_NOTE_RANGE_END) {
       event = event - ILT_RELATIVE_NOTE_RANGE_START;
       return event << 1;
    }
    event = event - key - 1;
    octave = DIV_12[event] + 1;
    event = MOD_12[event];
    event = INV_SCALES[scale][event];
    event = event | (octave << 5);
    return event;
}

pitch_interval_t event_from_pitch_interval(pitch_interval_t val, scale_t scale, uint8_t key)
{
    uint8_t octave, degree, sharp, event;
    octave = get_octave(val);
    degree = get_degree(val);
    if (octave == 0) {
        return ILT_RELATIVE_NOTE_RANGE_START + degree;
    }
    sharp = get_sharp(val);
    event = SCALES[scale][degree];
    event = event + (octave - 1) * 12;
    event = event + 1 + sharp + key;
    return event;
}

uint8_t get_octave(pitch_interval_t value)
{
    return (value >> 5);
}

uint8_t get_degree(pitch_interval_t value)
{
    return (value >> 1) & 0xf;
}

uint8_t get_sharp(pitch_interval_t value)
{
    return value & 1;
}