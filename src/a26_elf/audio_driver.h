#ifndef AUDIO_DRIVER_H
#define AUDIO_DRIVER_H

#include <stdint.h>

#include "vcsLib.h"
#include "platform.h"

// Both run during overblank and touch only the shadow state below.
void update_audio(void);
void clear_audio(void);

// Dither steps per frame: one in write_audio, one at the top of the display
// kernel, one on each of the 13 row-to-row filler lines.
#define AUDIO_STEPS 15
#define AUDIO_STEP_TOP 1
#define AUDIO_STEP_ROW(row) (2 + (row))

extern uint8_t audio_control[MAX_CHANNELS];
extern uint8_t audio_volume[MAX_CHANNELS];
extern uint8_t audio_steps[AUDIO_STEPS][MAX_CHANNELS];

// Fractional tuning step, the ELF counterpart of the 7800 NMI handler: write
// one step's AUDF values, precomputed by update_audio, so the TIA's frequency
// alternates between AUDF and AUDF + 1 in the right proportion over the frame.
// No ARM work beyond the loads: anything more between bus accesses leaves the
// ARM late to feed the 6502 (Gopher2600 halts). 10 cycles on the bus
// (2x lda #/sta zp); clobbers A.
static inline __attribute__((always_inline)) void audio_dither(uint8_t step) {
    const uint8_t *s = audio_steps[step];
    vcsLda2(s[0]);
    vcsSta3(AUDF0);
    vcsLda2(s[1]);
    vcsSta3(AUDF1);
}

// Flush the shadow AUDC/AUDV state and the first AUDF step to the TIA;
// straight-line bus writes only, called right after vcsEndOverblank. 30 cycles
// on the bus.
static inline __attribute__((always_inline)) void write_audio(void) {
    vcsLda2(audio_control[0]);
    vcsSta3(AUDC0);
    vcsLda2(audio_volume[0]);
    vcsSta3(AUDV0);
    vcsLda2(audio_control[1]);
    vcsSta3(AUDC1);
    vcsLda2(audio_volume[1]);
    vcsSta3(AUDV1);
    audio_dither(0);
}

#endif /* AUDIO_DRIVER_H */
