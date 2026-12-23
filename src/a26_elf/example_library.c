#include "repl.h"

const char *example_library[EXAMPLE_LIBRARY_SIZE] = {
    "; tiamat 0.1\r" 
	"[e5 [b4 c5] d5 [c5 b4]]\r"
	"[a4 [a4 c5] e5 [d5 c5]]\r"
	"[b4 [~ c5] d5 e5]\r"
	"[c5 a4 a4 ~]\r"
	"[[~ d5] [~ f5] a5 [g5 f5]]\r"
	"[e5 [~ c5] e5 [d5 c5]]\r"
	"[b4 [b4 c5] d5 e5]\r"
	"[c5 a4 a4 ~]",
	"; harp: env=4 rings on\r"
	"ch0: env=4\r"
	"[c4 e4 g4 c5]\r"
	"[a3 c4 e4 a4]\r"
	"[f3 a3 c4 f4]\r"
	"[g3 b3 d4 g4]\r"
	"ch1: env=5\r"
	"c2 a1 f1 g1",
	"; simple beat\r"
	"; example of multiple and alternator\r"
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
	"; strings: env=10 swells\r"
	"ch0: env=10\r"
	"e4@2 c4@2 a3@2 [b3 d4]@2 ~\r"
	"ch1: env=10\r"
	"c3@2 a2@2 f2@2 g2@2 ~",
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
	" <[sd@3 sd] [sd@3 sd] [~ sd] [~ sd]>\r"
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
