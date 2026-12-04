; portamento.s - Atari 2600 sweep test for the 7800 audio interrupt handler
;
; Links the 2600 copy of the interrupt handler (audio_interrupt.s in this directory),
; but not audio_driver.s or its note tables.
; Channel 0 runs at a fixed AUDC0 = 4 and the frame code drives the handler's
; fractional tuning directly:
;
;   down sweep: subtract FRACTION_STEP from _audfq0 each frame; on borrow decrement
;               _audf0; when _audf0 reaches 0, switch to the up sweep
;   up sweep:   add FRACTION_STEP to _audfq0 each frame; on carry increment _audf0;
;               when _audf0 reaches AUDF_TOP, switch back
;
; _audf0:_audfq0 moves as one 16-bit value, so the pitch glides without steps.
;
; Display:
; - Player 0 (double width, white) is a vertical scale of two-digit hex labels, one per
;   AUDF value, with $00 (highest pitch) at the top and $1E (lowest pitch) at the bottom;
;   set HIGH_AUDF_AT_TOP = 1 to flip the scale.
; - Player 1 is an arrow beside the scale pointing at the current _audf0 + _audfq0 / 256.
;   It moves one scanline at a time between labels, so it glides with the pitch. It is red
;   on the down sweep (pitch and arrow rising) and yellow on the up sweep (falling).
; - A centered playfield bar in the same color grows from the bottom of the screen up to
;   the arrow.
;
; The 6507 has no interrupt pins, so the 7800's display list interrupt is replaced by a
; jsr NMIHandler every BLOCK_LINES scanlines (see notetest.s for the timing details). The
; visible kernel draws every scanline, including the two lines of each block that carry
; the handler call (see VisibleBlock).
;
; Built with ca65/ld65 (see a26_ca65.cfg), not dasm, since the audio sources are ca65.

        .include "atari2600.inc"

        .import         _audf0
        .import         _audfq0
        .import         NMIHandler
        .import         __DATA_LOAD__, __DATA_RUN__, __DATA_SIZE__

; ----------------------------------
; constants

.ifdef SYSTEM_PAL60
; PAL colors, mapped by Al_Nafuur @ AtariAge (as in tiamat.asm)
COLOR_DOWN = $65                ; red
COLOR_UP = $2E                  ; yellow
.else
COLOR_DOWN = $43                ; red
COLOR_UP = $1F                  ; yellow
.endif
COLOR_SCALE = $0E               ; white (the same on NTSC and PAL)

AUDC_VALUE = 4
AUDV_VALUE = 10

; added to or subtracted from _audfq0 each frame: 256 / 16 = 16 frames per AUDF step,
; so a full sweep from AUDF_TOP to 0 takes 30 * 16 = 480 frames (~8 seconds)
FRACTION_STEP = 16

; NMIHandler writes AUDF0 = _audf0 + carry, and AUDF is 5 bits, so _audf0 must stay
; below 31 or a carry wraps the register to 0
AUDF_TOP = 30

DIRECTION_DOWN = $00            ; fraction and AUDF down (pitch rising)
DIRECTION_UP = $80              ; fraction and AUDF up (pitch falling)

; frame layout: 262 = 6 (vsync block) + 8 * (4 vblank + 24 visible + 4 overscan blocks)
BLOCK_LINES = 8
VBLANK_BLOCKS = 4
VISIBLE_BLOCKS = 24
OVERSCAN_BLOCKS = 4
VISIBLE_LINES = VISIBLE_BLOCKS * BLOCK_LINES
        .assert 6 + BLOCK_LINES * (VBLANK_BLOCKS + VISIBLE_BLOCKS + OVERSCAN_BLOCKS) = 262, error, "frame is not 262 lines"

; TIM64T value for a work block. The RIOT decrements once right after the write, so INTIM
; reads 0 from 1 + 6 * 64 = 385 to 448 cycles after it, inside line 7 (lines 2-7 of the
; block span cycles 0-455). Work must finish within ~380 cycles.
WORK_TIMER = 7

; scale orientation: 1 puts AUDF_TOP ($1E, lowest pitch) at the top of the screen and $00
; (highest pitch) at the bottom; 0 flips it so $00 is at the top. The bar always grows
; from the bottom up to the arrow.
HIGH_AUDF_AT_TOP = 0

; scale layout: one row per AUDF value, a 5-line label and a blank line, centered
ROW_LINES = 6
LABEL_LINES = 5
LABEL_CENTER = 2                ; line of a row the arrow points at (middle of the label)
SCALE_ROWS = AUDF_TOP + 1
SCALE_TOP = (VISIBLE_LINES - SCALE_ROWS * ROW_LINES) / 2
SCALE_BOTTOM = VISIBLE_LINES - SCALE_ROWS * ROW_LINES - SCALE_TOP
        .assert SCALE_TOP >= 0, error, "scale doesn't fit the visible lines"

; arrow rows relative to marker_y (see MarkerGfx)
MARKER_ABOVE = 2
MARKER_BELOW = 2

; marker_y range: Sweep keeps _audf0 + _audfq0 / 256 within 0..AUDF_TOP (it turns at
; AUDF_TOP with _audfq0 = 0), so the arrow stays between the first and last row centers
MARKER_Y_MIN = SCALE_TOP + LABEL_CENTER
MARKER_Y_MAX = SCALE_TOP + AUDF_TOP * ROW_LINES + LABEL_CENTER
        .assert MARKER_Y_MIN >= MARKER_ABOVE, error, "arrow can leave the top of the screen"
        .assert MARKER_Y_MAX + MARKER_BELOW < VISIBLE_LINES, error, "arrow can leave the bottom"
; MarkerGfx is indexed by (line - marker_y) & $FF, so the arrow's offsets must not alias
; with any other line: positive offsets reach VISIBLE_LINES - 1 - MARKER_Y_MIN and
; negative ones -MARKER_Y_MAX
        .assert VISIBLE_LINES - 1 - MARKER_Y_MIN < 256 - MARKER_ABOVE, error, "arrow aliases"
        .assert 256 - MARKER_Y_MAX > MARKER_BELOW, error, "arrow aliases"

; horizontal positions (pixels from the left edge, approximate)
SCALE_X = 44                    ; labels: 16 pixels wide at double width
MARKER_X = 64                   ; arrow: 8 pixels, tip toward the labels
; the bar is PF2 bit 7 in reflected mode: pixels 76-83, the middle of the screen
BAR_PF2 = $80
DOUBLE_WIDTH = $05              ; NUSIZx value for a double-width player
PF_REFLECT = $01                ; CTRLPF value for a mirrored playfield

; ----------------------------------
; vars

        .zeropage

direction:       .res 1         ; DIRECTION_DOWN or DIRECTION_UP
marker_y:        .res 1         ; visible line the arrow points at (bar top)
temp:            .res 1

; ----------------------------------
; macros

; Fire NMIHandler the way a 7800 display list interrupt would. Use right after sta WSYNC.
; Exactly two scanlines pass before the caller's next sta WSYNC (see notetest.s).
.macro AUDIO_TICK
        .repeat 18
        nop
        .endrepeat
        jsr NMIHandler
.endmacro

; A BLOCK_LINES block that runs `work` during lines 2-7 and pads to the end of line 7
.macro WORK_BLOCK work
        sta WSYNC
        AUDIO_TICK              ; lines 0-1
        sta WSYNC               ; end line 1
        lda #WORK_TIMER
        sta TIM64T
        jsr work
:       lda INTIM
        bne :-
.endmacro

; Draw visible line Y: 30 cycles, constant (both tables are page aligned, see data).
; Writes GRP0 at +7, GRP1 at +23 and PF2 at +30 cycles. Clobbers A, X and the flags.
.macro DRAW_LINE
        lda ScaleGfx,y          ; 4  4
        sta GRP0                ; 3  7
        tya                     ; 2  9
        sec                     ; 2 11
        sbc marker_y            ; 3 14  C = line is at or below the arrow (bar on)
        tax                     ; 2 16
        lda MarkerGfx,x         ; 4 20  (line - marker_y) & $FF
        sta GRP1                ; 3 23
        lda #0                  ; 2 25
        ror                     ; 2 27  C into bit 7 = BAR_PF2
        sta PF2                 ; 3 30
.endmacro
        .assert BAR_PF2 = $80, error, "DRAW_LINE builds the bar from the carry in bit 7"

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

        ; copy NMIHandler into RAM: it rewrites its own operands
        ldx #0
:       lda __DATA_LOAD__,x
        sta __DATA_RUN__,x
        inx
        cpx #<__DATA_SIZE__
        bne :-

        ; _audf0/_audfq0 are operands inside the handler, so set them after the copy
        lda #AUDF_TOP
        sta _audf0
        lda #DIRECTION_DOWN
        sta direction
        lda #COLOR_DOWN
        sta COLUP1
        sta COLUPF
        lda #COLOR_SCALE
        sta COLUP0
        lda #DOUBLE_WIDTH
        sta NUSIZ0
        lda #PF_REFLECT
        sta CTRLPF
        lda #AUDC_VALUE
        sta AUDC0
        lda #AUDV_VALUE
        sta AUDV0
        jsr UpdateMarker

        ; position the players before the frame loop starts ticking
        ldx #0
        lda #SCALE_X
        jsr PosObject
        inx
        lda #MARKER_X
        jsr PosObject
        sta WSYNC
        sta HMOVE

Frame:
        ; vsync block: the one 6-line block, since 262 isn't a multiple of 8
        sta WSYNC
        lda #2
        sta VBLANK
        sta VSYNC
        AUDIO_TICK              ; lines 0-1
        sta WSYNC               ; end line 1
        sta WSYNC               ; end line 2
        lda #0
        sta VSYNC               ; vsync held for lines 0-2
        sta WSYNC               ; end line 3
        sta WSYNC               ; end line 4, next block ends line 5

        WORK_BLOCK FrameWork
        ldx #VBLANK_BLOCKS - 1
        jsr IdleBlocks

        ; line 7 of the last vblank block, cycle 14 (IdleBlocks' last dey/bne/dex/bne/rts).
        ; GRP0/GRP1/PF2 are 0 (see VisibleDone), so this line stays black with VBLANK off.
        ldy #0                  ; 2 16  Y = visible line
        sty VBLANK              ; 3 19

; One BLOCK_LINES block of the visible screen, unrolled. Every line runs DRAW_LINE right
; after its sta WSYNC, so the writes land in horizontal blank or left of the objects
; (the labels start at pixel SCALE_X, cycle ~37; PF2's bar bits at cycle ~47).
;
;   line 0: DRAW_LINE 30, iny 2, 2 nop 4 = 36, then jsr NMIHandler on cycle 36 exactly
;           as AUDIO_TICK's 18 nops would; the handler returns on line 1, cycle 6
;   line 1: DRAW_LINE from cycle 6 (writes by cycle 36), iny 2, sta WSYNC 3 = 41
;   2-6:    DRAW_LINE 30, iny 2, sta WSYNC 3 = 35
;   line 7: DRAW_LINE 30, iny 2, cpy 2, beq 2, jmp 3 = 39, and the sta WSYNC on top of
;           the next block (or of the overscan's IdleBlocks) ends the line
VisibleBlock:
        sta WSYNC               ; end line 7 of the previous block
        ; line 0
        DRAW_LINE               ; 30 30
        iny                     ;  2 32
        nop                     ;  2 34
        nop                     ;  2 36
        jsr NMIHandler          ; lines 0-1, back on line 1 cycle 6
        ; line 1
        DRAW_LINE
        iny
        sta WSYNC               ; end line 1
        ; lines 2-6
        .repeat BLOCK_LINES - 3
        DRAW_LINE
        iny
        sta WSYNC               ; end lines 2-6
        .endrepeat
        ; line 7
        DRAW_LINE
        iny
        cpy #VISIBLE_LINES
        beq VisibleDone         ; the unrolled block is too long for a bne back
        .assert >* = >VisibleDone, lderror, "beq VisibleDone crosses a page"
        jmp VisibleBlock
VisibleDone:
        .assert 1 + 1 + (BLOCK_LINES - 3) + 1 = BLOCK_LINES, error, "visible block is not BLOCK_LINES lines"

        ; line 7 of the last visible block, cycle 37 (beq taken, same page): blank from
        ; about pixel 58 on (past the labels, so this cuts only the last line of the bar)
        ; and clear the graphics for the line that turns VBLANK off next frame
        lda #2                  ; 2 39
        sta VBLANK              ; 3 42
        lda #0                  ; 2 44
        sta GRP0                ; 3 47
        sta GRP1                ; 3 50
        sta PF2                 ; 3 53
        ldx #OVERSCAN_BLOCKS    ; 2 55
        jsr IdleBlocks          ; 6 61, its sta WSYNC ends this line
        jmp Frame

; Run X blocks of BLOCK_LINES scanlines that only fire the audio tick
IdleBlocks:
        sta WSYNC
        AUDIO_TICK              ; lines 0-1
        ldy #BLOCK_LINES - 2
:       sta WSYNC               ; end lines 1-6, next block ends line 7
        dey
        bne :-
        dex
        bne IdleBlocks
        rts

; Once per frame (work block, ~380 cycle budget; this takes under 120)
FrameWork:
        jsr Sweep
        ; fall through

; Set marker_y from _audf0:_audfq0. Shared with Reset.
;   offset = _audfq0 * ROW_LINES / 256 (0-5), as (f / 2 + f / 4) / 32
;   HIGH_AUDF_AT_TOP: marker_y = SCALE_TOP + (AUDF_TOP - _audf0) * 6 + LABEL_CENTER - offset
;   otherwise:        marker_y = SCALE_TOP + _audf0 * 6 + LABEL_CENTER + offset
UpdateMarker:
        .assert ROW_LINES = 6, error, "UpdateMarker multiplies by 6"
        lda _audfq0
        lsr
        sta temp                ; f / 2
        lsr                     ; f / 4
        clc
        adc temp                ; f * 3 / 4, at most 190
        lsr
        lsr
        lsr
        lsr
        lsr                     ; f * 3 / 128, 0-5
        sta temp
.if HIGH_AUDF_AT_TOP
        lda #AUDF_TOP
        sec
        sbc _audf0              ; row from the top
.else
        lda _audf0
.endif
        asl
        sta marker_y            ; row * 2
        asl                     ; row * 4, C clear (row <= 30)
        adc marker_y            ; row * 6, C clear
.if HIGH_AUDF_AT_TOP
        adc #SCALE_TOP + LABEL_CENTER
        sec
        sbc temp
.else
        adc temp
        adc #SCALE_TOP + LABEL_CENTER
.endif
        sta marker_y
        rts

; Once per frame: step the fractional frequency in the current direction
Sweep:
        bit direction
        bmi @up
        sec
        lda _audfq0
        sbc #FRACTION_STEP
        sta _audfq0
        bcs @done               ; no borrow: AUDF stays
        dec _audf0
        bne @done
        lda #DIRECTION_UP       ; reached frequency 0
        ldx #COLOR_UP
        bne @turn
@up:
        clc
        lda _audfq0
        adc #FRACTION_STEP
        sta _audfq0
        bcc @done               ; no carry: AUDF stays
        inc _audf0
        lda _audf0
        cmp #AUDF_TOP
        bne @done
        lda #DIRECTION_DOWN     ; reached the top
        ldx #COLOR_DOWN
@turn:
        sta direction
        stx COLUP1
        stx COLUPF
@done:
        rts

; Set the horizontal position of object X (0 = P0, 1 = P1) to about A pixels; the move
; takes effect on the next HMOVE. Only used at reset, outside the frame timing.
PosObject:
        sta WSYNC
        sec
:       sbc #15
        bcs :-
        eor #7
        asl
        asl
        asl
        asl
        sta HMP0,x
        sta RESP0,x
        rts

; ----------------------------------
; data

; Page aligned so the indexed loads in DRAW_LINE never cross a page (constant 4 cycles).
; AUDIO_DATA is the page-aligned segment in a26_ca65.cfg (RODATA is only $20 aligned);
; audio_driver.s, which normally fills it, isn't linked into this ROM.
        .segment "AUDIO_DATA"
        .align 256

; Arrow, indexed by (line - marker_y) & $FF: rows -2..+2 sit at $FE, $FF, 0, 1, 2 and
; everything else is blank (the asserts on MARKER_Y_MIN/MAX rule out aliasing)
MarkerGfx:
        .byte %11111111         ;  0: tip row, level with the bar top
        .byte %01110000         ; +1
        .byte %00110000         ; +2
        .res 256 - 3 - MARKER_ABOVE, 0
        .byte %00110000         ; -2
        .byte %01110000         ; -1
        .assert * - MarkerGfx = 256, error, "MarkerGfx must be one page"
        .assert MARKER_ABOVE = 2 && MARKER_BELOW = 2, error, "MarkerGfx is 5 rows"

; 3x5 hex digits, 15 bits each: five 3-bit rows, top row in the high bits, bit 2 of a
; row is its left pixel
HEX_0 = %111101101101111
HEX_1 = %010110010010111
HEX_2 = %111001111100111
HEX_3 = %111001011001111
HEX_4 = %101101111001001
HEX_5 = %111100111001111
HEX_6 = %111100111101111
HEX_7 = %111001001010010
HEX_8 = %111101111101111
HEX_9 = %111101111001111
HEX_10 = %010101111101101       ; A
HEX_11 = %110101110101110       ; B
HEX_12 = %011100100100011       ; C
HEX_13 = %110101101101110       ; D
HEX_14 = %111100110100111       ; E
HEX_15 = %111100110100100       ; F

; One label line: row `line` (0 = top) of hex digits `hi` in bits 7-5 and `lo` in bits 3-1
.macro LABEL_LINE hi, lo, line
        .byte ((.ident(.sprintf("HEX_%d", hi)) >> ((4 - line) * 3)) & 7) << 5 | ((.ident(.sprintf("HEX_%d", lo)) >> ((4 - line) * 3)) & 7) << 1
.endmacro

; Player 0 graphics per visible line: SCALE_TOP blank lines, then one ROW_LINES row per
; AUDF value (high digit in bits 7-5, low digit in bits 3-1, then a blank line), then
; SCALE_BOTTOM blank lines. One page after MarkerGfx, so page aligned too.
ScaleGfx:
        .res SCALE_TOP, 0
        .repeat SCALE_ROWS, row
.if HIGH_AUDF_AT_TOP
scale_value .set AUDF_TOP - row
.else
scale_value .set row
.endif
scale_hi .set scale_value >> 4
scale_lo .set scale_value & $0F
        .repeat LABEL_LINES, line
        LABEL_LINE scale_hi, scale_lo, line
        .endrepeat
        .res ROW_LINES - LABEL_LINES, 0
        .endrepeat
        .res SCALE_BOTTOM, 0
        .assert * - ScaleGfx = VISIBLE_LINES, error, "ScaleGfx must have one byte per visible line"
        .assert <ScaleGfx = 0, lderror, "ScaleGfx must be page aligned"
        .assert <MarkerGfx = 0, lderror, "MarkerGfx must be page aligned"

        .segment "VECTORS"
        .word Reset             ; NMI (no pin on the 6507)
        .word Reset
        .word Reset             ; IRQ/BRK (unused: AUDIO_TICK calls NMIHandler with jsr)
