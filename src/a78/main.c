#include <atari7800.h>
#include "repl.h"

// define basic types for convenience
typedef unsigned char byte;	// 8-bit unsigned
typedef signed char sbyte;	// 8-bit signed
typedef unsigned short word;	// 16-bit signed

// https://8bitworkshop.com/v3.12.0/?platform=atari7800&file=wsync.c
#define STROBE(addr)	__asm__ ("sta %w", addr)
#define WSYNC()		STROBE(0x24)
#define MSTAT_VBLANK	0x80
#define SWCHA  280

// https://forums.atariage.com/topic/332834-atari7800-target-is-now-officially-in-cc65/
void main() {
    //
    // set up dll
    //

    // STEPS: call asm to build simple dll


            jsr s_build_terminal_dll
        jsr s_init_terminal // load sample data
        
//     bit MSTAT  ;Wait for VBLANK
//     bpl mainloop
    
//     inc frame
// ;
// ; DO NOTHING
// ;
    
// vbloop
//         bit MSTAT  ;Wait for VBLANK to end
//         bmi vbloop
        
//         jmp mainloop ;Loop


  byte y1 = 110;	// Y start of bar
  byte y2 = 10;		// height of bar
  byte i;
  while (1) {
    // wait for end of frame / start of vblank
    // vbloop
    //     bit MSTAT  ;Wait for VBLANK to end
    //     bmi vbloop
    while ((MARIA.mstat & MSTAT_VBLANK) == 0) ;
    // wait for end of vblank / start of frame
    while ((MARIA.mstat & MSTAT_VBLANK) != 0) ;
    // skip scanlines until at top of bar
    for (i=0; i<y1; i++) {
      WSYNC();
    }
    // set the background color on each scanline
    for (i=0; i<y2; i++) {
      MARIA.bkgrnd = SWCHA - i;
      WSYNC();
    }
    // clear the background after the final scanline
    MARIA.bkgrnd = 0;
    // move bar slowly downward
    y1++;
  }
}
