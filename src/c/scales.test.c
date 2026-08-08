#include <assert.h>
#include <stdio.h>

#include "scales.h"

int main(void) {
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
                inv[z] = last_y;
                z++;
            }
            inv[z] = y;
            z++;
            last_y = y;
        }
        while (z < SCALE_MODULUS[x]) {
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
    puts("scales.test: PASS");
    return 0;
}
