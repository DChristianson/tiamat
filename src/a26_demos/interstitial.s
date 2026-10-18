; interstitial.s - Atari 2600 test: short volume windows within each scanline, no display
;
; AUDF0 = AUDF_VALUE and AUDC0 = 4 stay fixed. AUDV0 is 0 except for two windows on
; every scanline: it is set to AUDV_VALUE at cycle 10 and back to 0 at cycle 20, and
; again at cycles 50 and 60 (each cycle is when the store writes). This tests whether
; the sound generator needs the volume to be on across one of the TIA's audio clocks.
;
; Every line, vsync lines included, runs the same code, so the windows never move.
;
; Built with ca65/ld65 (see a26_ca65.cfg). NTSC and PAL60 builds are identical, since
; nothing is drawn.

        .include "atari2600.inc"

; ----------------------------------
; constants

.ifndef AUDF_VALUE
AUDF_VALUE = 8
.endif
AUDC_VALUE = 4
AUDV_VALUE = 15                 ; volume during the windows

FRAME_LINES = 262
VSYNC_LINES = 3
; lines after vsync, split across two loops since it doesn't fit in one 8-bit count
LOOP_LINES = (FRAME_LINES - VSYNC_LINES - 1) / 2
.assert LOOP_LINES * 2 + VSYNC_LINES + 1 = FRAME_LINES, error, "frame isn't 262 lines"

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

; One scanline with volume windows at cycles 10-20 and 50-60, done by cycle 61.
; Needs A = AUDV_VALUE and X = 0.
.macro VOLUME_LINE
        sta WSYNC
        SLEEP 8                 ;  8  8
        sta AUDV0               ;  3  write at cycle 10
        SLEEP 7                 ;  7 18
        stx AUDV0               ;  3  write at cycle 20
        SLEEP 27                ; 27 48
        sta AUDV0               ;  3  write at cycle 50
        SLEEP 7                 ;  7 58
        stx AUDV0               ;  3  write at cycle 60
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
        lda #AUDF_VALUE
        sta AUDF0
        lda #AUDC_VALUE
        sta AUDC0               ; AUDV0 is already 0 from the clear
        ldx #0
        lda #AUDV_VALUE

Frame:
        VOLUME_LINE             ; line 0
        lda #2
        sta VSYNC
        lda #AUDV_VALUE
        VOLUME_LINE             ; line 1
        VOLUME_LINE             ; line 2
        VOLUME_LINE             ; line 3
        lda #0
        sta VSYNC               ; vsync held for lines 0-2
        lda #AUDV_VALUE
        ldy #LOOP_LINES
:       VOLUME_LINE
        dey
        bne :-
        ldy #LOOP_LINES
:       VOLUME_LINE
        dey
        bne :-
        jmp Frame

        .segment "VECTORS"
        .word Reset             ; NMI (no pin on the 6507)
        .word Reset
        .word Reset             ; IRQ/BRK (unused)
