#include "envelope.h"

#if ENVELOPE_PRESETS

/* The level for this frame, then advance a frame: hold on the sustain step while
   the note is on, and move to the next step when this one's frames run out.
   Separate from envelope.c so the 6502 builds, which step in assembly, don't
   link it. */
uint8_t envelope_step(uint8_t ch) {
    uint8_t pos = env_pos[ch];
    uint8_t step;
    if (pos >= ENV_END) {
        return 0;
    }
    step = envelopes[env_row[ch] + pos];
    if (pos != env_hold[ch] && --env_left[ch] == 0) {
        env_pos[ch] = ++pos;
        if (pos < ENV_END) {
            if (env_rel[ch]) {
                env_left[ch] = env_rel[ch];
            } else {
                uint8_t next = envelopes[env_row[ch] + pos] >> 4;
                env_left[ch] = next == ENV_STRETCH ? env_stretch[ch] : env_dur[next];
            }
        }
    }
    return step & 0x0f;
}

#endif // ENVELOPE_PRESETS
