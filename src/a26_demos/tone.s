; tone.s - Atari 2600 TIA frequency divider tests, no display
;
; Builds two ROMs from this file (see the Makefile):
;
;   tone      AUDC0 = 4 with AUDF0 = 8, a pure tone
;   tonesync  (-D SYNC_PATTERN) the same channel setup, but AUDF0 is set to 0 for one
;             scanline at startup, then alternates 24 and 8 every 8 scanlines forever.
;             The TIA clocks the audio divider twice per scanline, so 8 scanlines are
;             16 counts: the idea is that the divider never reaches the AUDF0 value
;             it is being compared against.
;
; Every scanline runs AudioLine, which writes AUDF0 at the same cycle of the line, and
; the hold count carries across frames, so the pattern doesn't reset or shift at vsync
; (262 lines isn't a multiple of the 16-line pattern). Both ROMs write AUDF0 on every
; line so they differ only in the values written. VBLANK stays on the whole time.
;
; Built with ca65/ld65 (see a26_ca65.cfg). NTSC and PAL60 builds are identical, since
; nothing is drawn.

        .include "atari2600.inc"

; ----------------------------------
; constants

AUDC_VALUE = 4
AUDV_VALUE = 8

.ifdef SYNC_PATTERN
AUDF_SYNC = 0                   ; written for one scanline to reset the divider
AUDF_HIGH = 24
AUDF_LOW = 8
.else
AUDF_HIGH = 31
AUDF_LOW = 31
.endif
AUDF_TOGGLE = AUDF_HIGH ^ AUDF_LOW
HOLD_LINES = 8                  ; scanlines per AUDF0 value
CYCLE_LINES = 80
FRAME_LINES = 262
VSYNC_LINES = 3
; lines after vsync, split across two loops since it doesn't fit in one 8-bit count
LOOP_LINES = (FRAME_LINES - VSYNC_LINES - 1) / 2
.assert LOOP_LINES * 2 + VSYNC_LINES + 1 = FRAME_LINES, error, "frame isn't 262 lines"

; ----------------------------------
; vars

        .zeropage

audf_next:       .res 1         ; AUDF0 value for the next scanline
hold:            .res 1         ; scanlines left before audf_next toggles
cycles:          .res 1 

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
        sta VBLANK
        lda #AUDC_VALUE
        sta AUDC0
        lda #AUDF_HIGH
        sta AUDF0
        sta audf_next
        lda #HOLD_LINES
        sta hold
        lda #AUDV_VALUE
        sta AUDV0
        lda #CYCLE_LINES
        sta cycles

.ifdef SYNC_PATTERN
        ; one scanline of AUDF0 = 0, written at the same cycle AudioLine uses, so the
        ; first AudioLine below replaces it exactly one scanline later
        ldy #AUDF_SYNC
        sty WSYNC
        sty AUDF0
.endif

Frame:
        jsr AudioLine           ; line 0
        lda #2
        sta VSYNC
        jsr AudioLine           ; line 1
        jsr AudioLine           ; line 2
        jsr AudioLine           ; line 3
        lda #0
        sta VSYNC               ; vsync held for lines 0-2
        ldx #LOOP_LINES
:       jsr AudioLine
        dex
        bne :-
        ldx #LOOP_LINES
:       jsr AudioLine
        dex
        bne :-
        jmp Frame

; One scanline: write AUDF0 two cycles after the line starts (the store's write cycle),
; then schedule the next line's value. Clobbers A and the flags; X and Y survive.
; The caller has ~45 cycles left in the line after it returns.
AudioLine:
        lda audf_next
        sta WSYNC               ;----
        sta AUDF0               ;3  3 same cycle on every line
        dec cycles              ;5  8
        beq @play               ;2 10
        dec hold                ;5 15
        bne @done               ;2 17
        lda #HOLD_LINES         ;2 19
        sta hold                ;3 22
        lda audf_next           ;3 25
        eor #AUDF_TOGGLE        ;2 27
        sta audf_next           ;3 30
@done:
        rts
@play:
        lda #AUDF_LOW           ;2 13
        sta audf_next           ;3 16
        lda #HOLD_LINES         ;2 17
        sta hold                ;3 20
        lda #CYCLE_LINES        ;2 22
        sta cycles              ;3 25
        lda #AUDF_HIGH          ;2 27
        sty AUDF0               ;3 30
        nop                     ;2
        nop                     ;2
        nop                     ;2
        nop                     ;2
        nop                     ;2
        sta AUDF0               ;3  43
        rts

        .segment "VECTORS"
        .word Reset             ; NMI (no pin on the 6507)
        .word Reset
        .word Reset             ; IRQ/BRK (unused)
