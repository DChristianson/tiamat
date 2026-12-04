#ifndef AUDIO_DRIVER_H
#define AUDIO_DRIVER_H

#include <stdint.h>

void update_audio(void);
void clear_audio(void);

extern uint8_t input0_latch;
extern uint8_t input1_latch;
extern uint8_t paddle_dump;
#pragma zpsym("input0_latch")
#pragma zpsym("input1_latch")
#pragma zpsym("paddle_dump")

#endif /* AUDIO_DRIVER_H */
