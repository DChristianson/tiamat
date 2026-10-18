; notetest.s - Atari 2600 test ROM for the 7800 audio driver
;
; Links the 2600 copies of the 7800 audio driver and interrupt handler (audio_driver.s
; and audio_interrupt.s in this directory) and alternates two notes between the TIA
; channels. Player 0 shows the note playing on channel 0,
; player 1 the note on channel 1, and a rest blanks the player.
;
; The 6507 has no interrupt pins, so the 7800's display list interrupt is replaced by a
; jsr NMIHandler every BLOCK_LINES scanlines. The handler runs from RAM as it does on the
; 7800, but returns with rts and doesn't save registers (see audio_interrupt.s).
;
; Built with ca65/ld65 (see a26_ca65.cfg), not dasm, since the audio sources are ca65.

        .include "atari2600.inc"

        ; audio_driver.s imports these as absolute, so export them that way too
        .export         _channel_note: absolute
        .export         _channel_tuning: absolute
        .export         _channel_ticks: absolute
        .import         _update_audio
        .import         NMIHandler
        .import         __DATA_LOAD__, __DATA_RUN__, __DATA_SIZE__

; ----------------------------------
; constants

.ifdef SYSTEM_PAL60
; PAL colors, mapped by Al_Nafuur @ AtariAge (as in tiamat.asm)
COLOR_P0 = $65                  ; red
COLOR_P1 = $2E                  ; yellow
.else
COLOR_P0 = $43                  ; red
COLOR_P1 = $1F                  ; yellow
.endif

; note indexes, matching NOTE_C_4/NOTE_G_4 in audio_driver.s and C_4/G_4 in notes.h
NOTE_REST = 0
NOTE_A = 37                     ; C_4
NOTE_B = 44                     ; G_4

TUNING_RING = 0                 ; _channel_tuning value that uses the fractional (interrupt) path

; frames per sequence step; must stay below the 22-entry BASIC_ADSR table in audio_driver.s
; because _update_audio indexes it with _channel_ticks and nothing else resets it
STEP_FRAMES = 20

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

_channel_note:   .res 2         ; note per channel, read by _update_audio
_channel_tuning: .res 2         ; 0 = ring (fractional) tuning
_channel_ticks:  .res 2         ; ADSR position per channel
step:            .res 1         ; current index into SEQ_CHANNEL0/SEQ_CHANNEL1
step_timer:      .res 1         ; frames left in the current step
gfx_ptr0:        .res 2         ; player 0 graphic for channel 0's note
gfx_ptr1:        .res 2         ; player 1 graphic for channel 1's note

; ----------------------------------
; macros

; Fire NMIHandler the way a 7800 display list interrupt would. Use right after sta WSYNC.
; The jsr lands ~36 cycles into the line and the handler (46 cycles including jsr/rts)
; ends partway through the next line, so exactly two scanlines pass before the caller's
; next sta WSYNC. That holds for up to ~8 cycles of caller setup before the delay and a
; handler of roughly 40-105 cycles, so small changes to audio_interrupt.s keep the timing.
; The handler clobbers A and the flags; X and Y survive.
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

        lda #COLOR_P0
        sta COLUP0
        lda #COLOR_P1
        sta COLUP1
        lda #QUAD_WIDTH
        sta NUSIZ0
        sta NUSIZ1

        ; coarse position the players before the frame loop starts its tick schedule
        sta WSYNC
        ldx #5
:       dex
        bne :-
        sta RESP0               ; ~cycle 29: left of center
        ldx #5
:       dex
        bne :-
        sta RESP1               ; ~cycle 58: right of center

        lda #TUNING_RING
        sta _channel_tuning
        sta _channel_tuning+1
        lda #SEQ_LENGTH - 1     ; first frame advances to step 0
        sta step
        lda #1
        sta step_timer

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

        ldy #0
VisibleBlock:
        sta WSYNC
        lda #0
        sta VBLANK
        AUDIO_TICK              ; lines 0-1, players hold the previous row
        sta WSYNC               ; end line 1
        lda (gfx_ptr0),y
        sta GRP0
        lda (gfx_ptr1),y
        sta GRP1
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

; Once per frame: advance the sequence, then let the driver set up the next frame
FrameWork:
        dec step_timer
        bne @update
        lda #STEP_FRAMES
        sta step_timer
        ldx step
        inx
        cpx #SEQ_LENGTH
        bcc :+
        ldx #0
:       stx step
        lda SEQ_CHANNEL0,x
        sta _channel_note
        jsr GfxForNote
        sta gfx_ptr0
        stx gfx_ptr0+1
        ldx step
        lda SEQ_CHANNEL1,x
        sta _channel_note+1
        jsr GfxForNote
        sta gfx_ptr1
        stx gfx_ptr1+1
        lda #0
        sta _channel_ticks
        sta _channel_ticks+1
@update:
        jmp _update_audio

; In: A = note. Out: A/X = lo/hi address of its VISIBLE_BLOCKS-row graphic
GfxForNote:
        cmp #NOTE_A
        beq @a
        cmp #NOTE_B
        beq @b
        lda #<GfxRest
        ldx #>GfxRest
        rts
@a:     lda #<GfxNoteA
        ldx #>GfxNoteA
        rts
@b:     lda #<GfxNoteB
        ldx #>GfxNoteB
        rts

; ----------------------------------
; data

        .rodata

; one entry per step: channel 0 plays NOTE_A while channel 1 rests, then they swap
SEQ_CHANNEL0:
        .byte NOTE_A, NOTE_REST
SEQ_CHANNEL1:
        .byte NOTE_REST, NOTE_B
SEQ_LENGTH = * - SEQ_CHANNEL1

; graphics are one row per visible block (8 scanlines), with the shape centered
GfxRest:
        .res VISIBLE_BLOCKS, 0

GfxNoteA:                       ; single eighth note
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

GfxNoteB:                       ; beamed eighth notes
        .res 8, 0
        .byte %00111111
        .byte %00100001
        .byte %00100001
        .byte %00100001
        .byte %01100011
        .byte %11100111
        .byte %11100111
        .byte %01000010
        .res 8, 0

        .segment "VECTORS"
        .word Reset             ; NMI (no pin on the 6507)
        .word Reset
        .word Reset             ; IRQ/BRK (unused: AUDIO_TICK calls NMIHandler with jsr)
