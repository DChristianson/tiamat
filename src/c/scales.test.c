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
            uint8_t octave = v / 12;
            while (z < v && z < SCALE_SIZE) {
                last_y = last_y + 1;
                inv[z] = last_y;
                z++;
            }
            if (z >= SCALE_SIZE) {
                break;
            }
            last_y = (octave << 5) + (y << 1);
            inv[z] = last_y;
            z++;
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

    // test pitch interval encoding and decoding
    for (int scale = 0; scale < SCALE_COUNT; scale++) {
        uint8_t key = MOD_12[C_4 - 1];
        uint8_t note = 1;
        uint8_t octave = 1;
        while (note < ILT_NOTE_RANGE_END) {
            for (int degree = 0; degree < SCALE_MODULUS[scale]; degree++) {
                if (scale == 5 && ((octave == 5 && degree == 0) || degree == 7)) {
                    // BUGBUG: skip test of overlapping scales
                    continue;
                }
                uint8_t value = make_value(octave, degree, 0);
                uint8_t next_note = note + SCALES[scale][degree];
                uint8_t encoded_note = pitch_interval_from_event(next_note, scale, key);
                if (encoded_note != value) {
                    printf("Scale %d: pitch_interval_from_event(%d, %d, 0) = %d, expected %d = make_value(%d, %d, 0)\n",
                           scale, next_note, scale, encoded_note, value, octave, degree);
                    assert(0);
                }
                uint8_t decoded_octave = get_octave(value);
                uint8_t decoded_degree = get_degree(value);
                uint8_t decoded_sharp = get_sharp(value);
                if (decoded_octave != octave || decoded_degree != degree || decoded_sharp != 0) {
                    printf("Scale %d: Decoded value %d: octave=%d, degree=%d, sharp=%d, expected octave=%d, degree=%d, sharp=0\n",
                           scale, value, decoded_octave, decoded_degree, decoded_sharp, octave, degree);                      
                    assert(0);
                }
            }
            note += 12;
            octave += 1;
        }
        // relative degree
        for (int degree = 0; degree < 16; degree++) {
            uint8_t next_note = ILT_RELATIVE_NOTE_RANGE_START + degree;
            uint8_t value = make_value(0, degree, 0);
            uint8_t encoded_note = pitch_interval_from_event(next_note, scale, key);
            if (encoded_note != value) {
                printf("Scale %d: pitch_interval_from_event(%d, %d, 0) = %d, expected %d = make_value(%d, 0, 0)\n",
                        scale, next_note, scale, encoded_note, value, degree);
                assert(0);
            }
            uint8_t decoded_octave = get_octave(value);
            uint8_t decoded_degree = get_degree(value);
            uint8_t decoded_sharp = get_sharp(value);
            if (decoded_octave != 0 || decoded_degree != degree || decoded_sharp != 0) {
                printf("Scale %d: Decoded value %d: octave=%d, degree=%d, sharp=%d, expected octave=0, degree=%d, sharp=0\n",
                        scale, value, decoded_octave, decoded_degree, decoded_sharp, degree);                      
                assert(0);
            }
        }
    }

    // test pitch - interval modulo addition
    for (int scale = 0; scale < SCALE_COUNT; scale++) {
        for (int octave = 0; octave < 8; octave++) {
            for (int a = 0; a < SCALE_MODULUS[scale]; a++) {
                for (int b = 0; b < SCALE_MODULUS[scale]; b++) {
                    uint8_t degree = scale_step(scale, a + b);
                    uint8_t value = scale_add_mod(make_value(octave, a, 0), make_value(0, b, 0), scale);
                    uint8_t decoded_octave = get_octave(value);
                    uint8_t decoded_degree = get_degree(value);
                    uint8_t decoded_sharp = get_sharp(value);
                    if (decoded_octave != octave || decoded_degree != degree || decoded_sharp != 0) {
                        printf("Scale %d: %d + %d, octave=%d, degree=%d, sharp=%d, expected octave=%d, degree=%d, sharp=0", scale, a, b, decoded_octave, decoded_degree, decoded_sharp, octave, degree);
                        assert(0);
                    }
                }
            }
        }
    }

    // test interval - pitch modulo addition
    for (int scale = 0; scale < SCALE_COUNT; scale++) {
        for (int octave = 0; octave < 8; octave++) {
            for (int a = 0; a < SCALE_MODULUS[scale]; a++) {
                for (int b = 0; b < SCALE_MODULUS[scale]; b++) {
                    uint8_t degree = scale_step(scale, a + b);
                    uint8_t value = scale_add_mod(make_value(0, a, 0), make_value(octave, b, 0), scale);
                    uint8_t decoded_octave = get_octave(value);
                    uint8_t decoded_degree = get_degree(value);
                    uint8_t decoded_sharp = get_sharp(value);
                    if (decoded_octave != octave || decoded_degree != degree || decoded_sharp != 0) {
                        printf("Scale %d: %d + %d, octave=%d, degree=%d, sharp=%d, expected octave=%d, degree=%d, sharp=0", scale, a, b, decoded_octave, decoded_degree, decoded_sharp, octave, degree);
                        assert(0);
                    }
                }
            }
        }
    }

    // test pitch - interval modulo subtraction
    for (int scale = 0; scale < SCALE_COUNT; scale++) {
        for (int octave = 0; octave < 8; octave++) {
            for (int a = 0; a < SCALE_MODULUS[scale]; a++) {
                for (int b = 0; b < SCALE_MODULUS[scale]; b++) {
                    uint8_t degree = scale_step(scale, a - b);
                    uint8_t value = scale_sub_mod(make_value(octave, a, 0), make_value(0, b, 0), scale);
                    uint8_t decoded_octave = get_octave(value);
                    uint8_t decoded_degree = get_degree(value);
                    uint8_t decoded_sharp = get_sharp(value);
                    if (decoded_octave != octave || decoded_degree != degree || decoded_sharp != 0) {
                        printf("Scale %d: %d - %d, octave=%d, degree=%d, sharp=%d, expected octave=%d, degree=%d, sharp=0", scale, a, b, decoded_octave, decoded_degree, decoded_sharp, octave, degree);
                        assert(0);
                    }
                }
            }
        }
    }

    // test interval - pitch modulo subtraction
    for (int scale = 0; scale < SCALE_COUNT; scale++) {
        for (int octave = 0; octave < 8; octave++) {
            for (int a = 0; a < SCALE_MODULUS[scale]; a++) {
                for (int b = 0; b < SCALE_MODULUS[scale]; b++) {
                    uint8_t degree = scale_step(scale, a - b);
                    uint8_t value = scale_sub_mod(make_value(0, a, 0), make_value(octave, b, 0), scale);
                    uint8_t decoded_octave = get_octave(value);
                    uint8_t decoded_degree = get_degree(value);
                    uint8_t decoded_sharp = get_sharp(value);
                    if (decoded_octave != octave || decoded_degree != degree || decoded_sharp != 0) {
                        printf("Scale %d: %d - %d, octave=%d, degree=%d, sharp=%d, expected octave=%d, degree=%d, sharp=0", scale, a, b, decoded_octave, decoded_degree, decoded_sharp, octave, degree);
                        assert(0);
                    }
                }
            }
        }
    }

    for (int scale = 0; scale < SCALE_COUNT; scale++) {
        if (scale == 5) {
            continue; // KLUDGE: skip BASIC
        }
        uint8_t first_note = event_from_pitch_interval(make_value(5, 0 , 0), scale, 0);
        uint8_t last_note = event_from_pitch_interval(make_value(4, SCALE_MODULUS[scale] - 1, 0), scale, 0);
        
        uint8_t a = pitch_interval_from_event(last_note, scale, 0);
        uint8_t b = make_value(0, 1, 0);
        uint8_t value = scale_add(a, b, scale);
        uint8_t pitch = event_from_pitch_interval(value, scale, 0);
        if (pitch != first_note) {
            printf("Scale %d: %d + 1 = %d, expected %d (%d) (%x + %x = %x, expected %x)\n", scale, last_note, pitch, first_note, a, b, value, pitch_interval_from_event(first_note, scale, 0));
            assert(0);
        }

        a = pitch_interval_from_event(first_note, scale, 0);
        b = make_value(0, 1, 0);
        value = scale_sub(a, b, scale);
        pitch = event_from_pitch_interval(value, scale, 0);
        if (pitch != last_note) {
            printf("Scale %d: %d - 1 = %d, expected %d (%d) (%x - %x = %x, expected %x)\n", scale, first_note, pitch, last_note, a, b, value, pitch_interval_from_event(last_note, scale, 0));
            assert(0);
        }

        a = make_value(7, SCALE_MODULUS[scale] - 1, 0);
        b = make_value(0, 1, 0);
        value = scale_add(a, b, scale);
        if (value != a) {
            printf("Scale %d: %d + 1 = %d, expected %d  (%x + %x = %x, expected %x)\n", scale, a, value, a, a, b, value, a);
            assert(0);
        }
    }

    puts("scales.test: PASS");
    return 0;
}
