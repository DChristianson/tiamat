#include "envelope.h"
#include "tiamat.h"

#if ENVELOPE_PRESETS

/* Step durations: F<n> lasts n frames, FS stretches to the note (see envelope.h). */
#define F1   0x00
#define F2   0x10
#define F3   0x20
#define F4   0x30
#define F6   0x40
#define F8   0x50
#define F12  0x60
#define F16  0x70
#define F24  0x80
#define F32  0x90
#define F48  0xA0
#define F64  0xB0
#define F96  0xC0
#define F128 0xD0
#define F192 0xE0
#define FS   0xF0

/* Row header: the sustain step (0 for none) and the release: CUT, OWN, or RATE(F<n>),
   n frames a step. */
#define HEADER(sustain, release) (((sustain) << 4) | (release))
#define CUT ENV_RELEASE_CUT
#define OWN ENV_RELEASE_OWN
#define RATE(f) ((f) >> 4)

const uint8_t env_dur[16] = {
    1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 0 /* stretched */
};

/* The presets. Levels fall by about 0.82 a step, as AUDV is close to linear in
   amplitude. Rows 0 and 1 play exactly as the envelope before presets did. */
const uint8_t envelopes[ENV_ROWS * ENV_ROW_SIZE] = {
    // 0 decay: the default, a decay that fills the note
    HEADER(0, CUT), 5|F1, 10|F1, 15|F2,
        15|FS, 12|FS, 12|FS, 12|FS, 8|FS, 7|FS, 6|FS, 5|FS, 4|FS, 3|FS, 2|FS, 1|FS,
    // 1 sustain: full level until the note ends
    HEADER(3, CUT), 5|F1, 10|F1, 15|F1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    // 2 organ
    HEADER(1, OWN), 15|F1, 8|F1, 3|F1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    // 3 piano: about 4 s, a rest damps it
    HEADER(0, RATE(F2)), 15|F2, 13|F3, 12|F4, 11|F6, 10|F8, 9|F12, 8|F12, 7|F16,
        6|F16, 5|F24, 4|F24, 3|F32, 2|F32, 1|F48, 0,
    // 4 harp: a pluck, then a ring of about 2.2 s; a rest damps it
    HEADER(0, RATE(F4)), 15|F1, 14|F1, 13|F1, 12|F1, 11|F8, 9|F8, 7|F8, 6|F8,
        5|F12, 4|F12, 3|F16, 2|F24, 1|F32, 0, 0,
    // 5 harp, bass strings: a ring of about 4.3 s
    HEADER(0, RATE(F4)), 15|F1, 14|F1, 13|F1, 12|F1, 11|F16, 9|F16, 7|F16, 6|F16,
        5|F24, 4|F24, 3|F32, 2|F48, 1|F64, 0, 0,
    // 6 pluck, guitar
    HEADER(0, RATE(F2)), 15|F1, 13|F2, 11|F3, 9|F4, 7|F4, 6|F4, 5|F4, 4|F4,
        3|F4, 2|F6, 1|F6, 0, 0, 0, 0,
    // 7 mallet, marimba: rings through a rest
    HEADER(0, OWN), 15|F1, 12|F1, 10|F2, 8|F3, 6|F4, 5|F4, 4|F4, 3|F4,
        2|F6, 1|F6, 0, 0, 0, 0, 0,
    // 8 bell, vibes
    HEADER(0, OWN), 15|F1, 13|F2, 12|F6, 11|F12, 10|F16, 9|F16, 8|F24, 7|F24,
        6|F32, 5|F32, 4|F48, 3|F48, 2|F64, 1|F96, 0,
    // 9 brass: swells, settles at 11
    HEADER(8, OWN), 6|F1, 10|F1, 13|F1, 15|F2, 14|F2, 13|F2, 12|F3, 11|F1,
        8|F2, 5|F2, 3|F2, 1|F2, 0, 0, 0,
    // 10 bowed strings: a slow attack, sustains at 13
    HEADER(8, OWN), 3|F3, 6|F3, 9|F3, 11|F3, 13|F3, 15|F6, 14|F12, 13|F1,
        11|F4, 9|F4, 7|F4, 5|F4, 3|F4, 1|F4, 0,
    // 11 flute, woodwind: sustains at 12
    HEADER(7, OWN), 4|F1, 8|F1, 11|F1, 14|F1, 15|F2, 13|F2, 12|F1,
        8|F2, 4|F2, 1|F2, 0, 0, 0, 0, 0,
    // 12 pad: an attack of about 1 s, sustains at 12, a release of about 2 s
    HEADER(10, OWN), 1|F8, 3|F8, 5|F8, 7|F8, 9|F8, 11|F8, 13|F8, 15|F12,
        13|F48, 12|F1, 9|F24, 6|F24, 4|F24, 2|F24, 1|F24,
    // 13 lead: sustains at 11
    HEADER(5, OWN), 15|F2, 14|F3, 13|F3, 12|F4, 11|F1, 7|F2, 3|F2, 1|F2,
        0, 0, 0, 0, 0, 0, 0,
    // 14, 15: not yet used, the same as 0
    HEADER(0, CUT), 5|F1, 10|F1, 15|F2,
        15|FS, 12|FS, 12|FS, 12|FS, 8|FS, 7|FS, 6|FS, 5|FS, 4|FS, 3|FS, 2|FS, 1|FS,
    HEADER(0, CUT), 5|F1, 10|F1, 15|F2,
        15|FS, 12|FS, 12|FS, 12|FS, 8|FS, 7|FS, 6|FS, 5|FS, 4|FS, 3|FS, 2|FS, 1|FS,
};

#ifdef __CC65__
#pragma bss-name (push, "TIAMAT")
#endif
uint8_t env_row[MAX_CHANNELS];
uint8_t env_pos[MAX_CHANNELS];
uint8_t env_left[MAX_CHANNELS];
uint8_t env_hold[MAX_CHANNELS];
uint8_t env_rel[MAX_CHANNELS];
uint8_t env_stretch[MAX_CHANNELS];
uint8_t env_note[MAX_CHANNELS];
uint8_t env_gate[MAX_CHANNELS];
#ifdef __CC65__
#pragma bss-name (pop)
#endif

#if !ENVELOPE_EVENTS_ASM
/* The events. The 7800 has these in 6502 instead (src/a78/envelope_event.inc, which
   must leave the same state; make test-env checks it): ENVELOPE_EVENTS_ASM. */

/* frames of a step byte, for channel ch */
static uint8_t step_frames(uint8_t ch, uint8_t step) {
    step >>= 4;
    return step == ENV_STRETCH ? env_stretch[ch] : env_dur[step];
}

/* A note starts: the preset in channel_env, stretched steps by channel_decay_shift
   (so call it after update_channels sets that). */
void envelope_note(uint8_t ch, uint8_t note) {
    // static: cc65 is much faster with these out of the C stack, and this is not reentrant
    static const uint8_t *row;
    static uint8_t shift;
    env_row[ch] = (channel_env[ch] & 0x0f) << 4;
    row = envelopes + env_row[ch];
    shift = channel_decay_shift[ch];
    env_stretch[ch] = shift > ENV_MAX_SHIFT ? 1 << ENV_MAX_SHIFT : 1 << shift;
    env_note[ch] = note;
    env_gate[ch] = 1;
    env_hold[ch] = row[0] >> 4;
    env_rel[ch] = 0;
    env_pos[ch] = 1;
    env_left[ch] = step_frames(ch, row[1]);
}

/* A rest after a note: release, as its preset's header says. In a preset with a
   sustain step, the release is the steps after it: a rest goes to the first of
   them at or below the level playing, so the level never rises as the note ends. */
void envelope_rest(uint8_t ch) {
    static const uint8_t *row;
    static uint8_t release;
    static uint8_t sustain;
    static uint8_t level;
    static uint8_t pos;
    if (!env_gate[ch]) {
        return; // released already, or never started
    }
    env_gate[ch] = 0;
    env_hold[ch] = 0;
    row = envelopes + env_row[ch];
    release = row[0] & 0x0f;
    sustain = row[0] >> 4;
    if (release == ENV_RELEASE_CUT) {
        env_pos[ch] = ENV_END;
        return;
    }
    env_rel[ch] = release == ENV_RELEASE_OWN ? 0 : env_dur[release];
    if (env_pos[ch] >= ENV_END) {
        return;
    }
    if (sustain != 0 && env_pos[ch] <= sustain) {
        // the level heard last: this step's, or the one before if this one hasn't
        // played yet (its frames are all left)
        pos = env_pos[ch];
        if (pos > 1 && env_left[ch] == step_frames(ch, row[pos])) {
            pos--;
        }
        level = row[pos] & 0x0f;
        pos = sustain + 1;
        while (pos < ENV_END && (row[pos] & 0x0f) > level) {
            pos++;
        }
        env_pos[ch] = pos;
        env_left[ch] = env_rel[ch] ? env_rel[ch] : step_frames(ch, row[pos & 0x0f]);
    } else if (env_rel[ch] && env_left[ch] > env_rel[ch]) {
        env_left[ch] = env_rel[ch];
    }
}

/* Silence at once: a drum, a stopped channel, or a new pass. */
void envelope_cut(uint8_t ch) {
    env_gate[ch] = 0;
    env_hold[ch] = 0;
    env_pos[ch] = ENV_END;
}
#endif // !ENVELOPE_EVENTS_ASM

#endif // ENVELOPE_PRESETS
