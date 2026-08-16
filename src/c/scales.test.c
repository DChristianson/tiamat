#include <assert.h>
#include <stdio.h>
#include <math.h>
#include "scales.h"
#include "tiamat.h"

int main(void) {
    // test scales
    uint8_t inv[SCALE_SIZE];
    for (int x = 0; x < SCALE_COUNT; x++) {
        uint8_t z = 0;
        uint8_t last_y = 0;
        for (int y = 0; y < SCALE_SIZE; y++) {
            uint8_t v = SCALES[x][y];
            if (z > v) {
                // stop when we wrap around, assume the rest of the scale is a repeat of the first part
                break;
            }
            while (z < v) {
                last_y = last_y + 1;
                inv[z] = last_y;
                z++;
            }
            last_y = y << 1;
            inv[z] = last_y;
            z++;
        }
        while (z < SCALE_MODULUS[x]) {
            last_y = last_y + 1;
            inv[z] = last_y;
            z++;
        }
        // copy remainder of inv to wrap around
        for (int y = 0; z < SCALE_SIZE; y++, z++) {
            if (y >= SCALE_SIZE) {
                y = 0;
            }
            inv[z] = inv[y];
        }
        int fail = 0;
        for (int y = 0; y < SCALE_SIZE; y++) {
            uint8_t v = INV_SCALES[x][y];
            if (inv[y] != v) {
                fail++;
            }
        }
        if (fail > 0) {
            printf("Scale %d failed inversion test: inv={", x);
            for (int y = 0; y < SCALE_SIZE; y++) printf("%u%s", inv[y], y < SCALE_SIZE - 1 ? ", " : "}\n");
            assert(0);
        }
    }

    // test div 12 
    for (int i = -128; i < 128; i++) {
        int8_t expected = floor((double) i / 12.0);
        uint8_t index = i;
        int8_t v = (int8_t)DIV_12[index];
        if (v != expected) {
            printf("DIV_12[%d] = %d, expected %d\n", index, v, expected);
            assert(0);
        }
    }

    // test octave mapping
    for (int i = 0; i < 128; i++) {
        if (i == 0 || i >= ILT_NOTE_RANGE_END) {
            if (OCTAVE_OF[i] != 0) {
                printf("OCTAVE_OF[%d] = %d, expected 0\n", i, OCTAVE_OF[i]);
                assert(0);
            }
            continue;
        }
        uint8_t expected = (i - 1) / 12 + 1;
        uint8_t v = OCTAVE_OF[i];
        if (v != expected) {
            printf("OCTAVE_OF[%d] = %d, expected %d\n",
                     i, v, expected);
            assert(0);
        }
    }
    puts("scales.test: PASS");
    return 0;
}
