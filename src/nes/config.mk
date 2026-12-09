# Enkidu (NES/Famicom) build configuration shared by the TIAMAT library (src/c, TARGET=nes_6502),
# the Enkidu C frontend, and its assembly (ca65 -D defines symbols of the same names).
#
# RAM layout (see mmc3.cfg): all C data lives in the cart's 8 KB PRG-RAM at $6000-$7FFF
# (DATA, BSS, the editor buffer, 2 x MAX_PROGRAM_SIZE, the source index, the C stack at the top);
# internal RAM keeps zero page, the hardware stack, the sprite page and the NMI's row buffer.
#
# 32 columns is the whole nametable width; 24 buffer rows all fit on screen with the 2-row
# status bar below them, so the viewport never scrolls.
#
# MAX_CHANNELS=5: ch0-ch4, for the two pulse channels, triangle, noise and DMC (see enkidu_plan.md).
#
# __TRACK_ROW_STATUS__ makes repl.c mark the rows it changes (row_status), which the frontend
# uses to choose the rows the NMI copies to the screen. The 7800 doesn't need it: its display
# list reads the buffer directly.
NES_DFLAGS := -D REPL_BUFFER_COLS=32 -D REPL_BUFFER_ROWS=24 -D REPL_VIEWPORT_ROWS=24 \
                 -D MAX_PROGRAM_SIZE=512 -D MAX_CHANNELS=5 \
                 -D __TRACK_ROW_STATUS__
