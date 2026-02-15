
#include <stdint.h>

#include "vcsLib.h"
#include "tiamat.h"
#include "audio_driver.h"

/* Converted from _tunings.asm: SCALE_AUDCX_TIUNA */
const uint8_t SCALE_AUDCX_TIUNA[] = {
    6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,
    6,6,6,6,12,12,12,12,12,12,12,12,12,12,12,12,12,12,12,12,12,12,12,12,
    12,12,12,12,12,12,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,
    4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,
    /* specials */
    15, 8, 8
};

/* Converted from _tunings.asm: SCALE_AUDFX_TIUNA */
const uint8_t SCALE_AUDFX_TIUNA[] = {
    29,28,26,25,23,22,20,19,18,17,16,15,14,13,12,12,11,10,9,9,8,8,7,7,
    6,6,5,5,30,28,27,25,24,22,21,20,19,17,16,15,14,13,13,12,11,10,10,30,
    29,27,25,24,22,21,20,19,17,16,15,14,14,13,12,11,10,10,9,9,8,7,7,6,
    6,6,5,5,4,4,4,4,3,3,3,2,
    /* specials */
    30, 0, 8
};

/* Converted from _tunings.asm: SCALE_FRAQ_TIUNA */
const uint8_t SCALE_FRAQ_TIUNA[] = {
    248,59,151,11,149,51,230,171,130,106,97,104,124,157,203,5,74,153,243,85,193,53,176,52,
    190,78,229,130,192,248,73,179,51,201,115,49,0,225,210,209,224,252,36,89,153,228,57,201,
    1,81,187,58,208,122,55,6,230,215,214,228,0,40,93,157,232,61,155,3,115,235,107,242,
    128,20,174,78,244,158,77,1,185,117,53,249,
    /* specials: kick,hihat,snare,dha,dhin,na,ti,tun,te */
    0,0,0,0,0,0,0,0,0
};


uint8_t audio_fraq[MAX_CHANNELS] = {0};

void update_audio() {
    for (int ch = 0; ch < MAX_CHANNELS; ch++) {
        // set audio registers based on current note
        uint8_t note = channel_note[ch];
        if (note == 0) {
            // rest or out of range: disable sound
            vcsLda2(0);
            vcsSta3(AUDV0 + ch);
            continue;
        }
        note--;
        uint8_t freq = SCALE_AUDFX_TIUNA[note];
        uint8_t control = SCALE_AUDCX_TIUNA[note];
        uint8_t fraq = audio_fraq[ch] + SCALE_FRAQ_TIUNA[note];
        if (fraq < audio_fraq[ch]) {
            freq++;
        }
        audio_fraq[ch] = fraq;

        // set audio registers
        vcsLda2(freq);
        vcsSta3(AUDF0 + ch);
        vcsLda2(control);
        vcsSta3(AUDC0 + ch);
        vcsLda2(15); // example volume
        vcsSta3(AUDV0 + ch);
    }
}