#include "repl.h"

const uint8_t *example_library[] = {
    "; tiamat 0.1\r" 
	"[c5 d5 e5 f5]",
	// "; tiamat 0.1\r" 
	// "[e5 [b4 c5] d5 [c5 b4]]\r"
	// "[a4 [a4 c5] e5 [d5 c5]]\r"
	// "[b4 [~ c5] d5 e5]\r"
	// "[c5 a4 a4 ~]\r"
	// "[[~ d5] [~ f5] a5 [g5 f5]]\r"
	// "[e5 [~ c5] e5 [d5 c5]]\r"
	// "[b4 [b4 c5] d5 e5]\r"
	// "[c5 a4 a4 ~]",
	"; \"four on the floor\"\r"
	"; example of multiply operator\r"
	"kd*4",
	// "; simple beat\r"
	// "; example of multiple and alternator\r"
	// "[kd <hh sn>]*4",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
	// "; tiamat 0.1",
};