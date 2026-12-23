#ifndef ENKIDU_AUDIO_DRIVER_H
#define ENKIDU_AUDIO_DRIVER_H

#include <stdint.h>

/* audio_driver.s */
void __fastcall__ audio_init(uint8_t region);  // a REGION_ below
void update_audio(void);  // once a frame while playing, after update_controls
void envelope_tick(void); // once per playback tick, after update_channels
void clear_audio(void);

/* nmi.s: which machine this is, from the length of a frame in CPU cycles */
#define REGION_NTSC     0   // 60 Hz, 1.789773 MHz
#define REGION_PAL      1   // 50 Hz, 1.662607 MHz
#define REGION_DENDY    2   // 50 Hz, 1.773448 MHz
uint8_t detect_region(void);

#endif /* ENKIDU_AUDIO_DRIVER_H */
