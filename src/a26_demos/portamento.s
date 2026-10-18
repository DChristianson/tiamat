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
; Player 0 shows a note in a color for each sweep direction.
;
; The 6507 has no interrupt pins, so the 7800's display list interrupt is replaced by a
; jsr NMIHandler every BLOCK_LINES scanlines (see notetest.s for the timing details).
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

; TIM64T value for a work block. The RIOT decrements once right after the write, so INTIM
; reads 0 from 1 + 6 * 64 = 385 to 448 cycles after it, inside line 7 (lines 2-7 of the
; block span cycles 0-455). Work must finish within ~380 cycles.
WORK_TIMER = 7

QUAD_WIDTH = $07                ; NUSIZx value for a quad-width player

; ----------------------------------
; vars

        .zeropage

direction:       .res 1         ; DIRECTION_DOWN or DIRECTION_UP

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
        sta COLUP0
        lda #AUDC_VALUE
        sta AUDC0
        lda #AUDV_VALUE
        sta AUDV0
        lda #QUAD_WIDTH
        sta NUSIZ0

        ; coarse position player 0 near center before the frame loop starts ticking
        sta WSYNC
        ldx #8
:       dex
        bne :-
        sta RESP0               ; ~cycle 44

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

        WORK_BLOCK Sweep
        ldx #VBLANK_BLOCKS - 1
        jsr IdleBlocks

        ldy #0
VisibleBlock:
        sta WSYNC
        lda #0
        sta VBLANK
        AUDIO_TICK              ; lines 0-1, player holds the previous row
        sta WSYNC               ; end line 1
        lda GfxNote,y
        sta GRP0
        ldx #BLOCK_LINES - 3
:       sta WSYNC               ; end lines 2-6, next block ends line 7
        dex
        bne :-
        iny
        cpy #VISIBLE_BLOCKS
        bne VisibleBlock

        lda #2
        sta VBLANK
        ldx #OVERSCAN_BLOCKS
        jsr IdleBlocks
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
        stx COLUP0
@done:
        rts

; ----------------------------------
; data

        .rodata

; one row per visible block (8 scanlines), with the shape centered
GfxNote:                        ; single eighth note
        .res 8, 0
        .byte %00011000
        .byte %00011100
        .byte %00010110
        .byte %00010010
        .byte %00010000
        .byte %01110000
        .byte %11110000
        .byte %01100000
        .res 8, 0

        .segment "VECTORS"
        .word Reset             ; NMI (no pin on the 6507)
        .word Reset
        .word Reset             ; IRQ/BRK (unused: AUDIO_TICK calls NMIHandler with jsr)
