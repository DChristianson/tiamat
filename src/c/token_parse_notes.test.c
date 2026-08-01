#include <assert.h>
#include <stdio.h>
#include <string.h>

#include "tiamat.h"
#include "notes.h"

#define TEST_OUT_CAP 256

int randint(void) {
    return 0;
}

static void expect_next_token_value(const char *expected_token, uint8_t expected_value) {
    int len;
    do {
        len = read_token();
        if (len < 0) {
            fprintf(stderr, "read_token failed: len=%d\n", len);
            assert(0);
        }
    } while (len > 0 && token[0] == ' ' && token[1] == '\0');

    if (len <= 0) {
        fprintf(stderr, "token mismatch: expected token='%s', got EOF\n", expected_token);
        assert(0);
    }

    if (strcmp(token, expected_token) != 0) {
        fprintf(
            stderr,
            "token mismatch: expected token='%s', got token='%s'\n",
            expected_token,
            token
        );
        assert(0);
    }

    {
        uint8_t actual_value = parse_token();
        if (actual_value != expected_value) {
            fprintf(
                stderr,
                "value mismatch for token='%s': expected=%u, got=%u\n",
                token,
                (unsigned int)expected_value,
                (unsigned int)actual_value
            );
            assert(0);
        }
    }
}

int main(void) {
    static const uint8_t src[] =
        "c d e f g a b "
        "c4 d4 e4 f4 g4 a4 b4 "
        "cs ds es fs gs as bs "
        "c# d# e# f# g# a# b# "
        "cs4 ds4 es4 fs4 gs4 as4 bs4 "
        "c#4 d#4 e#4 f#4 g#4 a#4 b#4 "
        "kd hh sn cr "
        "ch0 ch1 n key scale adsr tuning"
        ;

    uint8_t out[TEST_OUT_CAP];
    uint8_t play[TEST_OUT_CAP];
    memset(out, 0, sizeof(out));
    memset(play, 0, sizeof(play));

    init_context(src, out, play, TEST_OUT_CAP, 0);
    reset_compiler_state();

    /* Naturals with no octave (default octave). */
    expect_next_token_value("c", C_5);
    expect_next_token_value("d", D_5);
    expect_next_token_value("e", E_5);
    expect_next_token_value("f", F_5);
    expect_next_token_value("g", G_5);
    expect_next_token_value("a", A_5);
    expect_next_token_value("b", B_5);

    /* Naturals with explicit octave. */
    expect_next_token_value("c4", C_4);
    expect_next_token_value("d4", D_4);
    expect_next_token_value("e4", E_4);
    expect_next_token_value("f4", F_4);
    expect_next_token_value("g4", G_4);
    expect_next_token_value("a4", A_4);
    expect_next_token_value("b4", B_4);

    /* Sharp via 's' suffix. */
    expect_next_token_value("cs", Cs5);
    expect_next_token_value("ds", Ds5);
    expect_next_token_value("es", F_5);
    expect_next_token_value("fs", Fs5);
    expect_next_token_value("gs", Gs5);
    expect_next_token_value("as", As5);
    expect_next_token_value("bs", C_6);

    /* Sharp via '#' suffix. */
    expect_next_token_value("c#", Cs5);
    expect_next_token_value("d#", Ds5);
    expect_next_token_value("e#", F_5);
    expect_next_token_value("f#", Fs5);
    expect_next_token_value("g#", Gs5);
    expect_next_token_value("a#", As5);
    expect_next_token_value("b#", C_6);

    /* Sharp + explicit octave via 's'. */
    expect_next_token_value("cs4", Cs4);
    expect_next_token_value("ds4", Ds4);
    expect_next_token_value("es4", F_4);
    expect_next_token_value("fs4", Fs4);
    expect_next_token_value("gs4", Gs4);
    expect_next_token_value("as4", As4);
    expect_next_token_value("bs4", C_5);

    /* Sharp + explicit octave via '#'. */
    expect_next_token_value("c#4", Cs4);
    expect_next_token_value("d#4", Ds4);
    expect_next_token_value("e#4", F_4);
    expect_next_token_value("f#4", Fs4);
    expect_next_token_value("g#4", Gs4);
    expect_next_token_value("a#4", As4);
    expect_next_token_value("b#4", C_5);

    /* Drum samples. */
    expect_next_token_value("kd", 84);
    expect_next_token_value("hh", 85);
    expect_next_token_value("sn", 86);
    expect_next_token_value("cr", 87);

    /* Channel samples. */
    expect_next_token_value("ch0", 0x78);
    expect_next_token_value("ch1", 0x79);

    /* Variables. */
    expect_next_token_value("n", 0x72);
    expect_next_token_value("key", 0x73);
    expect_next_token_value("sca", 0x74);
    expect_next_token_value("ads", 0x75);
    expect_next_token_value("tun", 0x76);


    assert(read_token() == 0);
    puts("token_parse_notes.test: PASS");
    return 0;
}
