/* Envelope presets (envelope.h): rows 0 and 1 against the envelope from before
   presets, frame for frame; the table's shape; and the release rules. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "tiamat.h"
#include "envelope.h"

/* the platform supplies randbyte; the envelope never calls it */
uint8_t randbyte(void) {
    return 0;
}

static int failures = 0;

#define CHECK(cond, ...) do { \
    if (!(cond)) { failures++; printf("FAIL %s:%d: ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); } \
} while (0)

/* The envelope before presets: BASIC_ADSR indexed by ticks, the attack one step a
   frame, the decay once every 2^shift frames, ticks held at 255. adsr=1 had shift 8. */
static const uint8_t BASIC_ADSR[] = {
    5, 10, 15, 15, 15, 12, 12, 12, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0
};
#define ADSR_LAST (sizeof(BASIC_ADSR) - 1)

static uint8_t old_level(int ticks, int shift) {
    if (ticks > 255) ticks = 255;
    if (ticks < 4) return BASIC_ADSR[ticks];
    int index = 4 + ((ticks - 4) >> shift);
    return BASIC_ADSR[index > (int)ADSR_LAST ? (int)ADSR_LAST : index];
}

static void start(uint8_t preset, uint8_t shift) {
    channel_env[0] = preset;
    channel_decay_shift[0] = shift;
    envelope_note(0, 25);
}

/* Rows 0 and 1, every shift and note length, then a rest (they cut). Up to frame
   255: past it the old envelope froze, which presets don't (plan section 4). */
static void test_rows_0_and_1_match_the_old_envelope(void) {
    for (int preset = 0; preset <= 1; preset++) {
        for (int shift = 0; shift <= ENV_MAX_SHIFT; shift++) {
            int old_shift = preset == 1 ? 8 : shift;
            for (int length = 1; length <= 300; length++) {
                start(preset, shift);
                for (int t = 0; t < length; t++) {
                    uint8_t level = envelope_step(0);
                    if (t <= 255) {
                        CHECK(level == old_level(t, old_shift),
                              "env=%d shift %d length %d frame %d: level %d, was %d",
                              preset, shift, length, t, level, old_level(t, old_shift));
                    }
                }
                envelope_rest(0);
                CHECK(envelope_step(0) == 0, "env=%d: a rest cuts", preset);
            }
        }
    }
}

/* The table: S names a step; stretched steps come after 4 frames, at most 12, as
   DECAY_LIMIT assumes; the spare rows are row 0. */
static void test_table_shape(void) {
    for (int row = 0; row < ENV_ROWS; row++) {
        const uint8_t *r = envelopes + row * ENV_ROW_SIZE;
        int sustain = r[0] >> 4;
        CHECK(sustain < ENV_ROW_SIZE, "row %d: sustain %d", row, sustain);
        int frames = 0, stretched = 0;
        for (int pos = 1; pos < ENV_ROW_SIZE; pos++) {
            if ((r[pos] >> 4) == ENV_STRETCH) {
                if (stretched == 0) {
                    CHECK(frames == ENV_ATTACK_TICKS, "row %d: stretched steps start after %d frames", row, frames);
                }
                stretched++;
            } else {
                CHECK(stretched == 0, "row %d step %d: a fixed step after stretched ones", row, pos);
                frames += env_dur[r[pos] >> 4];
            }
        }
        CHECK(stretched <= ENV_DECAY_TICKS, "row %d: %d stretched steps", row, stretched);
    }
    CHECK(memcmp(envelopes + 14 * ENV_ROW_SIZE, envelopes, ENV_ROW_SIZE) == 0, "row 14 is row 0");
    CHECK(memcmp(envelopes + 15 * ENV_ROW_SIZE, envelopes, ENV_ROW_SIZE) == 0, "row 15 is row 0");
}

/* Play a note for `on` frames, then a rest for `off`, into levels[]. */
static void play(uint8_t preset, int on, int off, uint8_t *levels) {
    start(preset, 0);
    for (int t = 0; t < on; t++) levels[t] = envelope_step(0);
    envelope_rest(0);
    for (int t = 0; t < off; t++) levels[on + t] = envelope_step(0);
}

/* A preset's levels with no rest, for `frames` frames. */
static void play_through(uint8_t preset, int frames, uint8_t *levels) {
    start(preset, 0);
    for (int t = 0; t < frames; t++) levels[t] = envelope_step(0);
}

static void expect(const char *name, const uint8_t *levels, int from, const uint8_t *want, int n) {
    for (int i = 0; i < n; i++) {
        CHECK(levels[from + i] == want[i], "%s: frame %d level %d, want %d", name, from + i, levels[from + i], want[i]);
    }
}

static void test_releases(void) {
    uint8_t a[2000], b[2000];

    // organ: holds 15, then its release steps at their own lengths
    play(2, 1000, 4, a);
    for (int t = 0; t < 1000; t++) CHECK(a[t] == 15, "organ: frame %d level %d", t, a[t]);
    expect("organ release", a, 1000, (const uint8_t[]){ 8, 3, 0, 0 }, 4);

    // brass: a rest during the attack (at 13) goes to the first release step at or below it
    play(9, 2, 10, a);
    expect("brass attack", a, 0, (const uint8_t[]){ 6, 10 }, 2);
    expect("brass release", a, 2, (const uint8_t[]){ 8, 8, 5, 5, 3, 3, 1, 1, 0, 0 }, 10);

    // strings released at every point of the attack: the level never rises
    for (int on = 1; on < 40; on++) {
        play(10, on, 60, a);
        for (int t = on; t < on + 60; t++) {
            CHECK(a[t] <= a[t - 1], "strings released at %d: rises at frame %d", on, t);
        }
        CHECK(a[on + 59] == 0, "strings released at %d: ends", on);
    }

    // brass held: settles at 11 and stays there
    play(9, 500, 0, a);
    CHECK(a[499] == 11, "brass sustain: level %d", a[499]);

    // pad: sustains at 12, releases a step every 24 frames
    play(12, 400, 130, a);
    CHECK(a[399] == 12, "pad sustain: level %d", a[399]);
    CHECK(a[400] == 9 && a[423] == 9 && a[424] == 6, "pad release: %d %d %d", a[400], a[423], a[424]);
    CHECK(a[400 + 4 * 24] == 1 && a[400 + 5 * 24] == 0, "pad release ends");

    // harp: a rest damps it, a step every 4 frames at most, down to 0
    play(4, 10, 60, a);
    play_through(4, 10, b);
    expect("harp before the rest", a, 0, b, 10);
    int last = 10, run = 0;
    for (int t = 10; t < 70; t++) {
        CHECK(a[t] <= a[t - 1] || t == 10, "harp release rises at frame %d", t);
        run = a[t] == a[t - 1] ? run + 1 : 0;
        CHECK(run < 4, "harp release: frame %d held more than 4 frames", t);
        if (a[t] == 0) { last = t; break; }
    }
    CHECK(last > 10 && last < 70 && a[last] == 0, "harp release reaches 0");

    // harp undisturbed rings for over 2 s
    play_through(4, 200, b);
    CHECK(b[120] > 0 && b[140] == 0, "harp rings 2.2 s: %d at 120, %d at 140", b[120], b[140]);

    // mallet: R=own, a rest changes nothing
    play(7, 5, 60, a);
    play_through(7, 65, b);
    expect("mallet rings through a rest", a, 0, b, 65);

    // piano: a rest shortens each step to 2 frames
    play(3, 30, 40, a);
    for (int t = 32; t < 70; t++) {
        CHECK(!(a[t] == a[t - 1] && a[t - 1] == a[t - 2] && a[t] != 0), "piano damped: held at frame %d", t);
    }

    // a second rest doesn't restart the release
    play(9, 2, 3, a);
    envelope_rest(0);
    CHECK(envelope_step(0) == 5, "brass: a second rest changes nothing");

    // a cut silences at once, a note restarts
    start(2, 0);
    envelope_step(0);
    envelope_cut(0);
    CHECK(envelope_step(0) == 0, "cut");
    envelope_rest(0);
    CHECK(envelope_step(0) == 0, "a rest after a cut stays silent");
    start(2, 0);
    CHECK(envelope_step(0) == 15, "a note after a cut");

    // the preset is chosen when the note starts
    start(9, 0);
    channel_env[0] = 2;
    envelope_step(0);
    envelope_rest(0);
    CHECK(envelope_step(0) == 5, "brass keeps its row after env= changes (released from 6)");

    // paddles give 0..31: the row is env & 15
    channel_env[0] = 16 + 2;
    channel_decay_shift[0] = 0;
    envelope_note(0, 25);
    CHECK(env_row[0] == 2 * ENV_ROW_SIZE, "env=18 plays row 2");
}

/* --envtest <dir>: the script for the 2600 ROM src/a26_demos/envtest.s (make test-env),
   which runs the 6502 envelope events and step (src/a78/envelope_event.inc and
   envelope_step.inc) on channel 1, and the levels this C gives for the same events.

   It runs a copy of envelope.c and envelope_step.c, built here under other names, whose
   table is the real one with rows 14 and 15 (unused by env=) swapped for test rows that
   no preset has yet: a sustain with a release at a set rate, and other edges. The ROM
   gets the same table.

   script.inc holds the table and the script, records of
     1 env shift note hash frames   a note (channel_env, channel_decay_shift, the note)
     2 hash frames                  a rest
     3 hash frames                  a cut
     4 frames                       no event
     0                              the end
   where hash is state_hash() after the event (the ROM plays 15 from then on if its
   state differs, which the levels catch) and frames (0..255) are the frames to step
   after it. levels.json holds the C levels, one a frame. */
#define envelopes envtest_envelopes
#define env_dur envtest_env_dur
#define env_row envtest_env_row
#define env_pos envtest_env_pos
#define env_left envtest_env_left
#define env_hold envtest_env_hold
#define env_rel envtest_env_rel
#define env_stretch envtest_env_stretch
#define env_note envtest_env_note
#define env_gate envtest_env_gate
#define envelope_note envtest_envelope_note
#define envelope_rest envtest_envelope_rest
#define envelope_cut envtest_envelope_cut
#define envelope_step envtest_envelope_step
#define step_frames envtest_step_frames
#define const /* a table the test can change */
#include "envelope.c"
#include "envelope_step.c"
#undef const

#define CH 1 /* not 0, so an unindexed store in the 6502 shows */

static const uint8_t TEST_ROWS[2][ENV_ROW_SIZE] = {
    // 14: sustain on step 6 at a rate of 3 frames a step; release steps out of order and
    // none at 0, so a rest from a low level runs past the end; stretched steps
    { HEADER(6, RATE(F3)), 0|F1, 7|F2, 11|FS, 15|F3, 13|FS, 12|F4,
      14|F2, 12|F1, 13|F2, 8|FS, 4|F6, 2|F3, 1|F2, 1|F2, 1|F2 },
    // 15: sustain on the last step at the slowest rate, so a release goes past the end
    { HEADER(15, RATE(F192)), 3|F2, 6|F1, 9|F3, 12|FS, 15|F2, 14|F1, 13|F1, 12|F1,
      11|F2, 10|F2, 9|F2, 8|F2, 7|F2, 6|F2, 5|FS },
};

static FILE *script, *levels;
static int script_bytes = 0, script_frames = 0;

static void emit_byte(uint8_t b) {
    fprintf(script, "%s$%02X", script_bytes % 16 ? ", " : "\n        .byte ", b);
    script_bytes++;
}

static uint8_t state_hash(void) {
    const uint8_t *state[] = {
        env_row, env_pos, env_left, env_hold, env_rel, env_stretch, env_note, env_gate
    };
    uint8_t h = 0;
    for (int i = 0; i < 8; i++) h = (uint8_t)((h << 1) | (h >> 7)) ^ state[i][CH];
    return h;
}

static void steps(int n) {
    for (int t = 0; t < n; t++) {
        fprintf(levels, "%s%d", script_frames ? "," : "", envelope_step(CH));
        script_frames++;
    }
}

/* the frames after an event, then records of no event for the rest */
static void frames(int n) {
    int first = n > 255 ? 255 : n;
    emit_byte(first);
    steps(first);
    for (n -= first; n > 0; n -= first) {
        first = n > 255 ? 255 : n;
        emit_byte(4);
        emit_byte(first);
        steps(first);
    }
}

static void note(int env, int shift, int note_, int n) {
    channel_env[CH] = env;
    channel_decay_shift[CH] = shift;
    envelope_note(CH, note_);
    emit_byte(1);
    emit_byte(env);
    emit_byte(shift);
    emit_byte(note_);
    emit_byte(state_hash());
    frames(n);
}

static void rest(int n) {
    envelope_rest(CH);
    emit_byte(2);
    emit_byte(state_hash());
    frames(n);
}

static void cut(int n) {
    envelope_cut(CH);
    emit_byte(3);
    emit_byte(state_hash());
    frames(n);
}

static uint32_t rng = 0x2600;
static int rnd(int n) {
    rng ^= rng << 13;
    rng ^= rng >> 17;
    rng ^= rng << 5;
    return (int)(rng % (uint32_t)n);
}

static int envtest(const char *dir) {
    // the script must fit the 4K ROM with the code and the table
    enum { SCRIPT_BUDGET = 3250 };
    static const int OFF[] = { 1, 2, 3, 5, 9, 4, 200 };
    char path[512];
    snprintf(path, sizeof(path), "%s/script.inc", dir);
    script = fopen(path, "w");
    snprintf(path, sizeof(path), "%s/levels.json", dir);
    levels = fopen(path, "w");
    if (!script || !levels) {
        fprintf(stderr, "envelope_test: can't write in %s\n", dir);
        return 1;
    }
    memcpy(envelopes + 14 * ENV_ROW_SIZE, TEST_ROWS, sizeof(TEST_ROWS));
    fprintf(script, "; generated by envelope_test --envtest (src/c/envelope.test.c): do not edit\n");
    fprintf(script, "\n_envelopes:");
    script_bytes = 0;
    for (int i = 0; i < ENV_ROWS * ENV_ROW_SIZE; i++) emit_byte(envelopes[i]);
    fprintf(script, "\n_env_dur:");
    script_bytes = 0;
    for (int i = 0; i < 16; i++) emit_byte(env_dur[i]);
    fprintf(script, "\nenvtest_script:");
    script_bytes = 0;
    fprintf(levels, "{\"levels\": [");

    // a rest and a cut before any note
    rest(2);
    cut(2);
    // every preset: a rest at every frame of the attack (every 5th past 10 frames), so
    // from every step, started or not; the next note comes during the release
    int cases = 0;
    for (int row = 0; row < ENV_ROWS; row++) {
        int shift = (row * 3) % 11; // past ENV_MAX_SHIFT too, which the note clamps
        int env = row + 16 * (row & 1); // the paddle's 16..31 play row & 15
        // the attack: frames until the sustain step, or the first 24
        channel_env[CH] = env;
        channel_decay_shift[CH] = shift;
        envelope_note(CH, 1);
        int attack = 0;
        while (attack < 60 && env_pos[CH] < ENV_END &&
               (env_hold[CH] ? env_pos[CH] != env_hold[CH] : attack < 24)) {
            envelope_step(CH);
            attack++;
        }
        envelope_cut(CH);
        for (int t = 0; t <= attack + 2; t += t < 10 ? 1 : 5) {
            note(env, shift, 1 + (cases % 255), t);
            rest(OFF[cases % (sizeof(OFF) / sizeof(OFF[0]))]);
            if (cases % 5 == 0) rest(1); // a second rest changes nothing
            cases++;
        }
    }
    cut(1);
    int systematic = script_bytes;
    // random events till the script is full
    while (script_bytes < SCRIPT_BUDGET) {
        int kind = rnd(100), r = rnd(10);
        int n = r < 6 ? 1 + rnd(6) : r < 9 ? 7 + rnd(34) : 41 + rnd(260);
        if (rnd(40) == 0) n = 0; // two events in one frame
        if (kind < 35) note(rnd(32), rnd(11), 1 + rnd(255), n);
        else if (kind < 92) rest(n);
        else cut(n);
    }
    // a cut and silence to end on, so a ROM stuck at 15 can't pass
    cut(5);
    emit_byte(0);
    fprintf(script, "\nENVTEST_SCRIPT_BYTES = %d\n", script_bytes);
    fprintf(levels, "]}\n");
    fclose(script);
    fclose(levels);
    printf("envelope_test: %d frames, %d script bytes (%d of every preset's attack, then random) in %s\n",
           script_frames, script_bytes, systematic, dir);
    return 0;
}

int main(int argc, char *argv[]) {
    if (argc == 3 && strcmp(argv[1], "--envtest") == 0) {
        return envtest(argv[2]);
    }
    test_rows_0_and_1_match_the_old_envelope();
    test_table_shape();
    test_releases();
    if (failures) {
        printf("envelope.test: %d FAILED\n", failures);
        return 1;
    }
    printf("envelope.test: PASS\n");
    return 0;
}
