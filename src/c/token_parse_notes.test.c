#include <assert.h>
#include <stdio.h>
#include <string.h>

#include "tiamat.h"
#include "notes.h"

#define TEST_OUT_CAP 256

uint8_t randbyte(void) {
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
        "c5 d5 e5 f5 g5 a5 b5 b7 "
        "cs ds es fs gs as bs "
        "c# d# e# f# g# a# b# "
        "cs5 ds5 es5 fs5 gs5 as5 bs5 "
        "c#5 d#5 e#5 f#5 g#5 a#5 b#5 "
        "bd kd hh sn cr sd rd "
        "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 "
        "ch0 ch1 ch2 ch3 ch4 ch5 ch6 ch7 "
        "rand n key scale adsr env tuning vol bend freq p0 p1 "
        "= - + * @ ? < > <? [ ] %+ %- |+ |- |~ ||~ ^ ^+ ^- "
        "n%+5 ch0^2 scale=3 [1]*2"
        ;

    uint8_t out[TEST_OUT_CAP];
    uint8_t play[TEST_OUT_CAP];
    memset(out, 0, sizeof(out));
    uint8_t src_index[SOURCE_INDEX_SIZE];
    memset(play, 0, sizeof(play));
    memset(src_index, 0, sizeof(src_index));

    init_context(src, out, play, src_index, TEST_OUT_CAP, 0);
    reset_compiler_state();

    /* Naturals with no octave (default octave). */
    expect_next_token_value("c", C_4);
    expect_next_token_value("d", D_4);
    expect_next_token_value("e", E_4);
    expect_next_token_value("f", F_4);
    expect_next_token_value("g", G_4);
    expect_next_token_value("a", A_4);
    expect_next_token_value("b", B_4);

    /* Naturals with explicit octave. */
    expect_next_token_value("c5", C_5);
    expect_next_token_value("d5", D_5);
    expect_next_token_value("e5", E_5);
    expect_next_token_value("f5", F_5);
    expect_next_token_value("g5", G_5);
    expect_next_token_value("a5", A_5);
    expect_next_token_value("b5", B_5);
    expect_next_token_value("b7", B_7);

    /* Sharp via 's' suffix. */
    expect_next_token_value("cs", Cs4);
    expect_next_token_value("ds", Ds4);
    expect_next_token_value("es", F_4);
    expect_next_token_value("fs", Fs4);
    expect_next_token_value("gs", Gs4);
    expect_next_token_value("as", As4);
    expect_next_token_value("bs", C_5);

    /* Sharp via '#' suffix. */
    expect_next_token_value("c#", Cs4);
    expect_next_token_value("d#", Ds4);
    expect_next_token_value("e#", F_4);
    expect_next_token_value("f#", Fs4);
    expect_next_token_value("g#", Gs4);
    expect_next_token_value("a#", As4);
    expect_next_token_value("b#", C_5);

    /* Sharp + explicit octave via 's'. */
    expect_next_token_value("cs5", Cs5);
    expect_next_token_value("ds5", Ds5);
    expect_next_token_value("es5", F_5);
    expect_next_token_value("fs5", Fs5);
    expect_next_token_value("gs5", Gs5);
    expect_next_token_value("as5", As5);
    expect_next_token_value("bs5", C_6);

    /* Sharp + explicit octave via '#'. */
    expect_next_token_value("c#5", Cs5);
    expect_next_token_value("d#5", Ds5);
    expect_next_token_value("e#5", F_5);
    expect_next_token_value("f#5", Fs5);
    expect_next_token_value("g#5", Gs5);
    expect_next_token_value("a#5", As5);
    expect_next_token_value("b#5", C_6);

    /* Drum samples. */
    expect_next_token_value("bd", 85);
    expect_next_token_value("kd", 85);
    expect_next_token_value("hh", 86);
    expect_next_token_value("sn", 87);
    expect_next_token_value("cr", 88);
    expect_next_token_value("sd", 87);
    expect_next_token_value("rd", 89);

    /* Relative scale. */
    expect_next_token_value("0", 0x60); 
    expect_next_token_value("1", 0x61);
    expect_next_token_value("2", 0x62);
    expect_next_token_value("3", 0x63);
    expect_next_token_value("4", 0x64);
    expect_next_token_value("5", 0x65);
    expect_next_token_value("6", 0x66);
    expect_next_token_value("7", 0x67);
    expect_next_token_value("8", 0x68);
    expect_next_token_value("9", 0x69);
    expect_next_token_value("10", 0x6a);
    expect_next_token_value("11", 0x6b);
    expect_next_token_value("12", 0x6c);
    expect_next_token_value("13", 0x6d);
    expect_next_token_value("14", 0x6e);
    expect_next_token_value("15", 0x6f);
    /* a number event holds 0..15: 16 is an error, not 0 */
    expect_next_token_value("16", 0);
    assert(error_code == ERROR_NUMBER_OUT_OF_RANGE);
    error_code = 0;

    /* Channel samples. */
    expect_next_token_value("ch0", 0x78);
    expect_next_token_value("ch1", 0x79);
    expect_next_token_value("ch2", 0x7a);
    expect_next_token_value("ch3", 0x7b);
    expect_next_token_value("ch4", 0x7c);
    expect_next_token_value("ch5", 0);
    expect_next_token_value("ch6", 0);
    expect_next_token_value("ch7", 0);

    /* Variables. */
    expect_next_token_value("ran", ILT_RAND_NOTE);
    expect_next_token_value("n", ILT_LAST_NOTE);
    expect_next_token_value("key", ILT_KEY);
    expect_next_token_value("sca", ILT_SCALE);
    expect_next_token_value("ads", ILT_ENV);
    expect_next_token_value("env", ILT_ENV);
    expect_next_token_value("tun", ILT_TUNING);
    expect_next_token_value("vol", ILT_VOLUME);
    expect_next_token_value("ben", ILT_BEND);
    expect_next_token_value("fre", ILT_FREQ);
    expect_next_token_value("p0", ILT_INPUT_0);
    expect_next_token_value("p1", ILT_INPUT_1);

    /* Operators and Misc Syntax. */
    expect_next_token_value("=", TOKEN_CODE_ASSIGN);
    expect_next_token_value("-", TOKEN_CODE_SUB);
    expect_next_token_value("+", TOKEN_CODE_ADD);
    expect_next_token_value("*", TOKEN_CODE_MULTIPLY);
    expect_next_token_value("@", TOKEN_CODE_STRETCH);
    expect_next_token_value("?", TOKEN_CODE_SKIP);
    expect_next_token_value("<", TOKEN_CODE_OPEN_ALTER);
    expect_next_token_value(">", TOKEN_CODE_CLOSE_ALTER);
    expect_next_token_value("<?", TOKEN_CODE_OPEN_CHOOSE);
    expect_next_token_value("[", TOKEN_CODE_OPEN_CYCLE);
    expect_next_token_value("]", TOKEN_CODE_CLOSE_CYCLE);
    expect_next_token_value("%+", TOKEN_CODE_ADD_MOD);
    expect_next_token_value("%-", TOKEN_CODE_SUB_MOD);
    expect_next_token_value("|+", TOKEN_CODE_ADD_SEMI);
    expect_next_token_value("|-", TOKEN_CODE_SUB_SEMI);
    expect_next_token_value("|~", TOKEN_CODE_BEND);
    expect_next_token_value("||~", TOKEN_CODE_BEND_WIDE);
    expect_next_token_value("^", TOKEN_CODE_SET_OCTAVE);
    expect_next_token_value("^+", TOKEN_CODE_ADD_OCTAVE);
    expect_next_token_value("^-", TOKEN_CODE_SUB_OCTAVE);

    /* a few simple expressions */
    expect_next_token_value("n", ILT_LAST_NOTE);
    expect_next_token_value("%+", TOKEN_CODE_ADD_MOD);
    expect_next_token_value("5", 0x65);
    expect_next_token_value("ch0", 0x78);
    expect_next_token_value("^", TOKEN_CODE_SET_OCTAVE);
    expect_next_token_value("2", 0x62);
    expect_next_token_value("sca", ILT_SCALE);
    expect_next_token_value("=", TOKEN_CODE_ASSIGN);
    expect_next_token_value("3", 0x63);
    expect_next_token_value("[", TOKEN_CODE_OPEN_CYCLE);
    expect_next_token_value("1", 0x61);
    expect_next_token_value("]", TOKEN_CODE_CLOSE_CYCLE);
    expect_next_token_value("*", TOKEN_CODE_MULTIPLY);
    expect_next_token_value("2", 0x62);

    assert(read_token() == 0);
    puts("token_parse_notes.test: PASS");
    return 0;
}
