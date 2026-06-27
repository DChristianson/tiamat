#include "repl.h"

const uint8_t *example_library[] = {
	"; TIAMAT 0.1\r" 
	"ch0:\r"
	"[e5 [b4 c5] d5 [c5 b4]]\r"
	"[a4 [a4 c5] e5 [d5 c5]]\r"
	"[b4 [~ c5] d5 e5]\r"
	"[c5 a4 a4 ~]\r"
	"[[~ d5] [~ f5] a5 [g5 f5]]\r"
	"[e5 [~ c5] e5 [d5 c5]]\r"
	"[b4 [b4 c5] d5 e5]\r"
	"[c5 a4 a4 ~]\r"
	// "ch1:\r"
	// "[[e2 e3] [e2 e3] [e2 e3] [e2 e3]]\r"
	// "[[a2 a3] [a2 a3] [a2 a3] [a2 a3]]\r"
	// "[[g#2 g#3] [g#2 g#3] [e2 e3] [e2 e3]]\r"
	// "[a2 a3 a2 a3 a2 a3 b1 c2]\r"
	// "[[e2 e3]*4]\r"
	// "[[a2 a3]*4]\r"
	// "[[g#2 g#3]*2 [e2 e3]*2]\r"
	// "[a2 a3 a2 a3 a2 a3 b1 c2]\r"
	// "[[d2 d3]*4]\r"
	// "[[c2 c3]*4]\r"
	// "[[b1 b2]*2 [e2 e3]*2]\r"
	// "[[a1 a2]*4]\r"
	,
	"; \"four on the floor\"\r"
	"; example of multiply operator\r"
	"kd*4",
	"; simple beat\r"
	"; example of multiple and alternator\r"
	"[kd <hh sn>]*4",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
};