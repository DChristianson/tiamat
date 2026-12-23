# Atari 7800 build configuration shared by the TIAMAT library (src/c, TARGET=a78_6502),
# the a78 C frontend, and the a78 assembly (ca65 -D defines symbols of the same names).
#
# RAM layout (see tiamat.cfg) is sized for the 7800's internal 4K RAM with these values:
#   RAM1 $1800-$203F  DATA + BSS + REPL storage (REPL_BUFFER_ROWS * REPL_BUFFER_COLS)
#   RAM2 $2100-$213F  status row (REPL_BUFFER_COLS)
#   RAM3 $2200-$27FF  2 x MAX_PROGRAM_SIZE + source index bitmap, C stack at the top
# ENVELOPE_EVENTS_ASM: envelope_note/rest/cut are envelope_event.s, not the C in src/c/envelope.c.
# Changing them may overflow a memory area; ld65 will report which one.
A78_DFLAGS := -D REPL_BUFFER_COLS=40 -D REPL_BUFFER_ROWS=24 -D REPL_VIEWPORT_ROWS=23 \
              -D MAX_PROGRAM_SIZE=512 -D ENVELOPE_EVENTS_ASM=1
