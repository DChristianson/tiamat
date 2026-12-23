#ifndef ENVELOPE_H
#define ENVELOPE_H

#include <stdint.h>
#include "platform.h"

/*
 * Envelope presets (env=, or adsr=): one 16-byte row each in `envelopes`
 * (plans/envelope_presets_plan.md).
 *
 * Byte 0 of a row is the header, SSSS RRRR:
 *   S  the sustain step, 1..15, held while the note is on; 0 for none
 *   R  the release when a rest ends the note: 0 cuts at once, 15 plays the
 *      steps left at their own lengths, 1..14 plays each for env_dur[R] frames
 * Bytes 1..15 are the steps, DDDD LLLL: level L (0..15, before vol scales it)
 * for env_dur[D] frames, or for D = ENV_STRETCH 1 << channel_decay_shift frames,
 * so the steps stretch to fill the note. Past step 15 the level is 0.
 *
 * update_channels starts, releases and cuts the envelope at each event
 * (envelope_note, envelope_rest, envelope_cut); the driver calls
 * envelope_step (or its 6502 copy) once a frame for the level.
 */

#define ENV_ROWS 16
#define ENV_ROW_SIZE 16
#define ENV_END 16      // env_pos past the last step: silent
#define ENV_STRETCH 15  // duration code for a step stretched to the note
#define ENV_RELEASE_CUT 0
#define ENV_RELEASE_OWN 15
// the largest decay shift: 1 << 7 frames a stretched step
#define ENV_MAX_SHIFT 7

extern const uint8_t envelopes[ENV_ROWS * ENV_ROW_SIZE];
extern const uint8_t env_dur[16];

// per channel, set at each event by update_channels and stepped by the driver
extern uint8_t env_row[MAX_CHANNELS];     // preset * 16, chosen when the note starts
extern uint8_t env_pos[MAX_CHANNELS];     // the step playing, 1..15, or ENV_END
extern uint8_t env_left[MAX_CHANNELS];    // frames left in this step
extern uint8_t env_hold[MAX_CHANNELS];    // the sustain step while the note is on, else 0
extern uint8_t env_rel[MAX_CHANNELS];     // frames a step while releasing at a set rate, else 0
extern uint8_t env_stretch[MAX_CHANNELS]; // frames of a stretched step
extern uint8_t env_note[MAX_CHANNELS];    // the note sounding, kept through its release
extern uint8_t env_gate[MAX_CHANNELS];    // 1 from a note's start until a rest

void envelope_note(uint8_t channel, uint8_t note);
void envelope_rest(uint8_t channel);
void envelope_cut(uint8_t channel);

// The level (0..15) for this frame, then advance a frame. Also in 6502
// assembly in the 7800 driver (src/a78/envelope_step.inc); keep them alike.
uint8_t envelope_step(uint8_t channel);

#endif
