; envtest.s - Atari 2600 test ROM for the 6502 envelope (make test-env)
;
; Runs src/a78/envelope_event.inc and envelope_step.inc, the 7800's (and later
; Enkidu's) copies of envelope_note/rest/cut in src/c/envelope.c and of envelope_step()
; in src/c/envelope_step.c, on channel 1 (not 0, so a store that misses ",x" shows), for
; a script of events that the host's C made (envelope_test --envtest,
; src/c/envelope.test.c, writes script.inc, with the table). It plays each frame's level
; on channel 0 as a constant (AUDC0 = 0), so the audio is the level itself.
; scripts/run_env_tests.mjs runs it in Stellerator headless and compares the levels with
; the C's (levels.json).
;
; After each event it hashes the channel's state as the C did (state_hash) and, if the
; hash differs from the script's, plays 15 from then on; the script ends in silence, so
; the levels catch that too.
;
; The audio, a frame at a time: LEAD_FRAMES of silence, then a ladder of the levels
; 1..15, a frame each (the harness learns each level's sample value from it), then the
; script, then silence.
;
; Each frame: 3 lines of vsync, then the timer for the rest of vblank, during which the
; frame's events run and its level is worked out and written to AUDV0, then the
; remaining lines. The frame is the same length every time; the write's place in it
; varies by a few lines, which the harness allows for by reading the middle of each frame.
;
; Built with ca65/ld65 (a26_ca65.cfg) by the top-level make test-env, with -I for the
; directory holding script.inc.

        .include "atari2600.inc"

LEAD_FRAMES = 30
VBLANK_TIMER = 43               ; 43 * 64 cycles: 36 lines of vblank
REST_LINES = 222                ; after vblank: 192 visible and 30 overscan

        .zeropage

; the envelope state (src/c/envelope.h) of channels 0 and 1, in this order, which
; state_hash reads
_env_row:       .res 2
_env_pos:       .res 2
_env_left:      .res 2
_env_hold:      .res 2
_env_rel:       .res 2
_env_stretch:   .res 2
_env_note:      .res 2
_env_gate:      .res 2
_channel_env:   .res 2          ; the core's, read by a note
_channel_decay_shift: .res 2
ENV_TMP:        .res 1
script_ptr:     .res 2
frames_left:    .res 1          ; to step before the next record
lead:           .res 1          ; frames of the lead and ladder left
ended:          .res 1
bad:            .res 1          ; a state differed from the C's

        .code

reset:
        sei
        cld
        ldx #$FF
        txs
        lda #0
:       sta $00,x               ; TIA registers and RAM
        dex
        bne :-
        sta AUDC0               ; a constant: the output is AUDV0
        sta AUDC1
        sta AUDV1
        lda #<envtest_script
        sta script_ptr
        lda #>envtest_script
        sta script_ptr+1
        lda #LEAD_FRAMES + 15
        sta lead

frame:
        lda #2
        sta WSYNC
        sta VSYNC
        sta WSYNC
        sta WSYNC
        sta WSYNC
        lda #0
        sta VSYNC
        lda #VBLANK_TIMER
        sta TIM64T

        jsr next_level
        sta AUDV0

wait:   lda INTIM
        bne wait
        sta WSYNC
        ldx #REST_LINES
:       sta WSYNC
        dex
        bne :-
        jmp frame

; The level for this frame, in A.
next_level:
        lda lead
        beq script
        dec lead
        cmp #16
        bcs silent              ; the lead
        eor #$0F                ; the ladder: 15 frames left plays 1, ... 1 left plays 15
        clc
        adc #1
        and #$0F
        rts
silent:
        lda #0
        rts

script:
        lda bad
        bne loud
        lda ended
        bne silent
        lda frames_left
        bne step
        ldy #0
        lda (script_ptr),y      ; a record: 1 note, 2 rest, 3 cut, 4 no event, 0 the end
        bne :+
        inc ended
        bne silent              ; always: ended is 1
:       ldx #1                  ; the channel
        iny                     ; Y = 1
        cmp #2
        bcc op_note
        beq op_rest
        cmp #3
        bne frames              ; 4: no event
        jsr _tm_env_cut
        jmp check1
op_rest:
        jsr _tm_env_rest        ; clobbers Y
check1: ldy #1
        bne check               ; always
op_note:
        lda (script_ptr),y
        sta _channel_env+1
        iny
        lda (script_ptr),y
        sta _channel_decay_shift+1
        iny
        lda (script_ptr),y      ; the note
        jsr _tm_env_note
        ldy #4
check:  jsr state_hash
        cmp (script_ptr),y
        beq :+
        inc bad
:       iny
frames: lda (script_ptr),y      ; frames to step, 0 for another record in this frame
        sta frames_left
        iny
        tya
        clc
        adc script_ptr
        sta script_ptr
        bcc script
        inc script_ptr+1
        bne script              ; always
step:
        dec frames_left
        ldx #1
        jmp _tm_env_step        ; A = the level
loud:
        lda #15
        rts

; The hash of channel 1's state, as state_hash() in envelope.test.c: each byte in
; turn, h = (h rotated left) xor byte. Returns it in A; keeps Y.
state_hash:
        lda #0
        ldx #0
:       asl
        adc #0
        eor _env_row+1,x
        inx
        inx
        cpx #16
        bne :-
        rts

        .include "envelope_step.inc"
        .include "envelope_event.inc"   ; after the step, which defines ENV_END

        .rodata

        .include "script.inc"

        .segment "VECTORS"
        .word reset             ; NMI
        .word reset             ; RESET
        .word reset             ; IRQ
