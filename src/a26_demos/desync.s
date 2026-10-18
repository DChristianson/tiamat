; desync.s - Atari 2600 test: hand-timing a frequency with short AUDF0 writes, no display
;
; After reset: one vsync and 37 lines of vblank, then 16 lines of AUDF0 = 0 with
; AUDC0 = 4 and AUDV0 = 10 to reset the divider. Then, forever, two "ticks" per scanline
; write AUDF0, one ahead of each of the TIA's two audio clocks (around cycles 2 and 26):
;
;   a counter starts at AUDF_VALUE and is decremented on every tick; on the tick it
;   reaches 0 AUDF0 = AUDF_VALUE and the counter reloads, otherwise AUDF0 = AUDF_OTHER
;   (never 0 or AUDF_VALUE)
;
; A store can't write before cycle 2 after WSYNC, so the update for the cycle 2 clock is
; written late in the previous line (cycle 41) and the update for the cycle 26 clock at
; cycle 22. Each tick writes a value computed on the previous tick, so the write always
; lands on the same cycle; the computation is a branch-free table lookup (16 cycles).
; The counter runs across frames, so vsync doesn't disturb the pattern.
;
; Built with ca65/ld65 (see a26_ca65.cfg). NTSC and PAL60 builds are identical, since
; nothing is drawn.

        .include "atari2600.inc"

; ----------------------------------
; constants

.ifndef AUDF_VALUE
AUDF_VALUE = 8                  ; f: ticks between AUDF0 = f writes (2 ticks per line)
.endif
.if AUDF_VALUE = 31
AUDF_OTHER = 30
.else
AUDF_OTHER = 31
.endif
.assert AUDF_VALUE >= 1 && AUDF_VALUE <= 31, error, "AUDF_VALUE must be 1-31"

AUDC_VALUE = 4
AUDV_VALUE = 10
SYNC_LINES = 16                 ; lines of AUDF0 = 0 before the test starts

; when each tick's AUDF0 write lands (a store writes on its last cycle). The TIA clocks
; the audio divider around cycles 2 and 26, and each write must land between the clock
; before it and the clock it is for.
CLOCK_26_WRITE = 22             ; after the cycle 2 clock, before the cycle 26 clock
CLOCK_2_WRITE = CLOCK_26_WRITE + 19  ; after the cycle 26 clock, before the next line's
                                     ; cycle 2 clock (fixed by NEXT_TICK's 16 cycles)
.assert CLOCK_26_WRITE > 2 && CLOCK_26_WRITE < 26, error, "cycle 26 write out of its window"
.assert CLOCK_2_WRITE > 26 && CLOCK_2_WRITE < 76, error, "cycle 2 write out of its window"

FRAME_LINES = 262
VSYNC_LINES = 3
VBLANK_LINES = 37
; test-frame lines after vsync, split across two loops since it doesn't fit in one 8-bit
; count; the startup frame enters the first loop partway so it is also 262 lines
LOOP_LINES = (FRAME_LINES - VSYNC_LINES - 1) / 2
.assert LOOP_LINES * 2 + VSYNC_LINES + 1 = FRAME_LINES, error, "frame isn't 262 lines"
STARTUP_LINES = VSYNC_LINES + VBLANK_LINES + SYNC_LINES
FIRST_LOOP_LINES = FRAME_LINES - STARTUP_LINES - LOOP_LINES
.assert FIRST_LOOP_LINES >= 1 && FIRST_LOOP_LINES <= 255, error, "startup doesn't fit the first frame"

; ----------------------------------
; vars

        .zeropage

count:           .res 1         ; ticks left until the next AUDF0 = AUDF_VALUE

; ----------------------------------
; macros

; Waste exactly `cycles` cycles (2 or more). bit $80 only reads RAM and sets flags.
; `cycles` is parenthesized everywhere because ca65 substitutes it as text, so an argument
; like `X - 2` would otherwise bind to `& 1` first.
.macro SLEEP cycles
        .assert (cycles) >= 2, error, "SLEEP needs at least 2 cycles"
.if (cycles) & 1
        bit $80
        .repeat ((cycles) - 3) / 2
        nop
        .endrepeat
.else
        .repeat (cycles) / 2
        nop
        .endrepeat
.endif
.endmacro

; Decrement count (reloading AUDF_VALUE after it reaches 0) and set X to the AUDF0 value
; for the next tick. Branch-free table lookups, so always 16 cycles wherever it lands.
; Clobbers A.
.macro NEXT_TICK
        ldx count               ; 3  3
        lda NextCount,x         ; 4  7  tables are 32-byte aligned: no page crossing
        sta count               ; 3 10
        lda TickValue,x         ; 4 14
        tax                     ; 2 16
.endmacro

; One scanline: AUDF0 writes at CLOCK_26_WRITE (22) and CLOCK_2_WRITE (41), done by
; cycle 58. X holds the first write's value on entry and the next line's on exit.
.macro TEST_LINE
        sta WSYNC
        SLEEP CLOCK_26_WRITE - 2 ; 20 20
        stx AUDF0               ;  3  write at cycle 22, for this line's cycle 26 clock
        NEXT_TICK               ; 16 39
        stx AUDF0               ;  3  write at cycle 41, for the next line's cycle 2 clock
        NEXT_TICK               ; 16 58
.endmacro

; ----------------------------------
; code

        .code

Reset:
        sei
        cld
        ldx #0
        txa
:       dex                     ; clear TIA registers and RAM, leaving SP = $FF
        txs
        pha
        bne :-

        lda #2
        sta VBLANK              ; nothing is drawn, so vblank stays on

        ; startup frame: vsync, vblank, then SYNC_LINES of AUDF0 = 0
        sta WSYNC
        sta VSYNC               ; line 0
        sta WSYNC               ; end line 0
        sta WSYNC               ; end line 1
        sta WSYNC               ; end line 2
        lda #0
        sta VSYNC               ; vsync held for lines 0-2
        ldy #VBLANK_LINES
:       sta WSYNC               ; end lines 3 to 3 + VBLANK_LINES - 1
        dey
        bne :-
        lda #AUDC_VALUE
        sta AUDC0
        lda #0
        sta AUDF0
        lda #AUDV_VALUE
        sta AUDV0
        ldy #SYNC_LINES - 1
:       sta WSYNC               ; end all but the last sync line
        dey
        bne :-
        ; during the last sync line, compute the first tick
        lda #AUDF_VALUE
        sta count
        NEXT_TICK
        ldy #FIRST_LOOP_LINES
        jmp FirstLoop

TestFrame:
        TEST_LINE               ; line 0
        lda #2
        sta VSYNC
        TEST_LINE               ; line 1
        TEST_LINE               ; line 2
        TEST_LINE               ; line 3
        lda #0
        sta VSYNC               ; vsync held for lines 0-2
        ldy #LOOP_LINES
FirstLoop:
        TEST_LINE
        dey
        bne FirstLoop
        ldy #LOOP_LINES
:       TEST_LINE
        dey
        bne :-
        jmp TestFrame

; ----------------------------------
; data

        .rodata

; indexed by count before a tick (1 to AUDF_VALUE). Aligned so the lda abs,x lookups
; never cross a page, which would add a cycle.
        .align 32
NextCount:                      ; count after the tick: count - 1, or a reload at 1
        .byte 0                 ; unused (count is never 0)
        .byte AUDF_VALUE
        .repeat 30, i
        .byte i + 1
        .endrepeat
        .align 32
TickValue:                      ; AUDF0 for the tick: AUDF_VALUE when count reaches 0
        .byte 0                 ; unused
        .byte AUDF_VALUE
        .res 30, AUDF_OTHER

        .segment "VECTORS"
        .word Reset             ; NMI (no pin on the 6507)
        .word Reset
        .word Reset             ; IRQ/BRK (unused)
