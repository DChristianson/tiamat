#ifndef AUDIO_DRIVER_H
#define AUDIO_DRIVER_H

#include <stdint.h>

#include "vcsLib.h"
#include "platform.h"

void update_audio();
void clear_audio();

extern uint8_t audio_freq[MAX_CHANNELS];
extern uint8_t audio_fraq[MAX_CHANNELS];
extern uint8_t audio_accum[MAX_CHANNELS];

// Fractional tuning step, the ELF counterpart of the 7800 NMI handler: add each
// channel's fractional part to its accumulator and write AUDF, plus one on a
// carry. Called once from update_audio and at fixed points in the display
// kernel, so the TIA's frequency alternates between AUDF and AUDF + 1 in the
// right proportion over the frame. 10 cycles on the bus (2x lda #/sta zp);
// clobbers A.
static inline __attribute__((always_inline)) void audio_dither(void) {
    for (uint8_t ch = 0; ch < 2; ch++) {
        uint8_t accum = audio_accum[ch];
        uint8_t next = accum + audio_fraq[ch];
        audio_accum[ch] = next;
        vcsLda2(audio_freq[ch] + (next < accum ? 1 : 0));
        vcsSta3(AUDF0 + ch);
    }
}

#endif /* AUDIO_DRIVER_H */
