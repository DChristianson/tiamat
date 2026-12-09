#include "repl.h"

/* The 7800 library (src/a78/example_library.c), reflowed so no line is wider than 31
   characters: the Enkidu editor is 32 columns, and a 32nd character wraps the line.
   Built with --rodata-name EXAMPLES (Makefile), so the table and its strings are in PRG bank 0,
   which the code reads only through bank_peek (see repl_example_open in main.c). */
const char * const example_library[EXAMPLE_LIBRARY_SIZE] = {
	"; Korobeiniki\r"
	"ch0:\r"
	"[e5 [b4 c5] d5 [c5 b4]]\r"
	"[a4 [a4 c5] e5 [d5 c5]]\r"
	"[b4 [~ c5] d5 e5]\r"
	"[c5 a4 a4 ~]\r"
	"[[~ d5] [~ f5] a5 [g5 f5]]\r"
	"[e5 [~ c5] e5 [d5 c5]]\r"
	"[b4 [b4 c5] d5 e5]\r"
	"[c5 a4 a4 ~]\r"
	"ch1:\r"
	"[[e2 e3]*4]\r"
	"[[a2 a3]*4]\r"
	"[[g#2 g#3]*2 [e2 e3]*2]\r"
	"[a2 a3 a2 a3 a2 a3 b1 c2]\r"
	"[[e2 e3]*4]\r"
	"[[a2 a3]*4]\r"
	"[[g#2 g#3]*2 [e2 e3]*2]\r"
	"[a2 a3 a2 a3 a2 a3 b1 c2]\r"
	,
	"; \"four on the floor\"\r"
	"; example of multiply operator\r"
	"kd*4",
	"; simple beat\r"
	"; multiply and alternator\r"
	"[kd <hh sn>]*4",
	"; Paddle input example\r"
	"[p0 p1]",
	"; The Entertainer\r"
	"; arrangement by Karri\r"
	"ch0:\r"
	"[d5 e5 c5 a4 a4 b4 g4 g4]\r"
	"[d4 e4 c4 a3 a3 b3 g3 g3]\r"
	"[d4 e4 c4 a3 a3 b3 a3 gs3]\r"
	"[g3 g3 ~ ~]\r"
	"ch1:\r"
	"~\r"
	"~\r"
	"[fs4 gs4 e4 cs4 ~ ds4 cs4 ~]\r"
	"[b3 ~ ~ ~]",
	"; \"Ring Tone\"\r"
	"; a cycle from 2600 Basic:\r"
	";   +5 -3 +8 -5\r"
	"[a3 e3 e3 a3 e3 c4 c4 e3]\r"
	"[c4 g3 g3 c4 g3 d3 d3 g3]\r"
	"[d3 b3 b3 d3 b3 f3 f3 b3]\r"
	"[f3 c3 c3 f3 c3 a3 a3 c3]",
	"; \"Ring Tone\" revisited\r"
	"; example of scale arithmetic\r"
	"n=c4\r"
	"scale=5\r"
	"[n%+5 n%-3 n n%-5]*2!4",
	"; quick arpeggiation\r"
	"[d4 <fs3 gs3> b3 <fs3 gs3>]*2\r"
	"[g4 b3 e4 b3 e4 a3 cs4 a3]",
	"; Amen break\r"
	"ch0:\r"
	"[\r"
	" <[bd bd]!3 [~ sd bd!2]>\r"
	" [sd@3 sd]\r"
	" <[~ sd bd!2]!2 [~ sd bd@2]!2>\r"
	" <[sd@3 sd] [sd@3 sd]\r"
	"  [~ sd] [~ sd]>\r"
	"]\r"
	"ch1:\r"
	"[rd!5 <rd@3 cr> rd!2]",
	"; chromatic scale, C3 to B6\r"
	"; compare the tunings\r"
	"[c3 cs3 d3 ds3 e3 f3 fs3 g3]\r"
	"[gs3 a3 as3 b3 c4 cs4 d4 ds4]\r"
	"[e4 f4 fs4 g4 gs4 a4 as4 b4]\r"
	"[c5 cs5 d5 ds5 e5 f5 fs5 g5]\r"
	"[gs5 a5 as5 b5 c6 cs6 d6 ds6]\r"
	"[e6 f6 fs6 g6 gs6 a6 as6 b6]",
};
