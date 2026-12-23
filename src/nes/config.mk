# Enkidu (NES/Famicom) build configuration shared by the TIAMAT library (src/c, TARGET=nes_6502),
# the Enkidu C frontend, and its assembly (ca65 -D defines symbols of the same names).
#
# RAM layout (see mmc3.cfg): working state (DATA, BSS, the source index, the C stack) in the
# console's 2 KB; the editor buffer and 2 x MAX_PROGRAM_SIZE in the cart's battery-backed 8 KB
# PRG-RAM at $6000.
#
# 32 columns is the whole nametable width; 24 buffer rows all fit on screen with the 2-row
# status bar below them, so the viewport never scrolls.
#
# MAX_CHANNELS=5: ch0-ch4, for the two pulse channels, triangle, noise and DMC (see plans/enkidu_plan.md).
#
# REPL_EXAMPLE_LOADER: the example library is in a ROM bank, so Esc L reads it through
# repl_example_open/next (main.c) rather than example_library[].
#
# __TRACK_ROW_STATUS__ makes repl.c mark the rows it changes (row_status), which the frontend
# uses to choose the rows the NMI copies to the screen. The 7800 doesn't need it: its display
# list reads the buffer directly.
#
# ENVELOPE_PRESETS=0: the driver still plays the envelope from before the env= presets, and the
# ROM has no room for them yet (plans/envelope_presets_plan.md, section 8).
NES_DFLAGS := -D REPL_BUFFER_COLS=32 -D REPL_BUFFER_ROWS=24 -D REPL_VIEWPORT_ROWS=24 \
                 -D MAX_PROGRAM_SIZE=512 -D MAX_CHANNELS=5 \
                 -D __TRACK_ROW_STATUS__ -D REPL_EXAMPLE_LOADER -D ENVELOPE_PRESETS=0
