; The events of an envelope preset (env=): the 6502 copy of envelope_note(),
; envelope_rest() and envelope_cut() in src/c/envelope.c, which it must match
; byte for byte in the state it leaves; make test-env runs it in the 2600 ROM
; src/a26_demos/envtest.s against the C. See src/c/envelope.h for the table and
; the state.
;
; The includer provides _envelopes (16 rows of 16 bytes), _env_dur (16 bytes), the
; per-channel arrays _env_row, _env_pos, _env_left, _env_hold, _env_rel,
; _env_stretch, _env_note and _env_gate, and the core's _channel_env and
; _channel_decay_shift, all indexed by X; and ENV_TMP, one byte of zero page that
; these may clobber (tmp1 in a cc65 program). Nothing here is 7800-only.
;
; X = channel. Each keeps X and clobbers A and Y; _tm_env_note takes the note in A.

.ifndef ENV_END
ENV_END = 16                    ; envelope.h
ENV_STRETCH = 15
.endif
ENV_RELEASE_OWN = 15
ENV_MAX_SHIFT = 7

; A note starts: the preset in _channel_env (latched now), stretched steps of
; 1 << _channel_decay_shift frames, at most 1 << ENV_MAX_SHIFT.
_tm_env_note:
        sta _env_note,x
        lda #1
        sta _env_gate,x
        sta _env_pos,x
        ldy _channel_decay_shift,x
        cpy #ENV_MAX_SHIFT + 1
        bcc @shift
        ldy #ENV_MAX_SHIFT
@shift: dey                     ; A = 1 << shift
        bmi @stretch
        asl
        bne @shift              ; always
@stretch:
        sta _env_stretch,x
        lda _channel_env,x      ; the row: (env & 15) * 16
        asl
        asl
        asl
        asl
        sta _env_row,x
        tay
        lda _envelopes,y        ; the header: hold on the sustain step
        lsr
        lsr
        lsr
        lsr
        sta _env_hold,x
        lda #0
        sta _env_rel,x
        lda _envelopes+1,y      ; the first step's frames
        jsr _tm_env_frames
        sta _env_left,x
        rts

; Silence at once: a drum, a stopped channel, or a new pass.
_tm_env_cut:
        lda #0
        sta _env_gate,x
        sta _env_hold,x
        lda #ENV_END
        sta _env_pos,x
:       rts

; A rest after a note: release, as the preset's header says. With a sustain step,
; go to the first release step at or below the level heard, so it never rises.
_tm_env_rest:
        lda _env_gate,x
        beq :-                  ; released already, or never started (the rts above)
        lda #0
        sta _env_gate,x
        sta _env_hold,x
        ldy _env_row,x
        lda _envelopes,y        ; the release
        and #$0F
        beq _tm_env_cut         ; ENV_RELEASE_CUT
        cmp #ENV_RELEASE_OWN
        bne @rate
        lda #0                  ; the steps' own lengths
        beq @rel                ; always
@rate:  tay
        lda _env_dur,y
@rel:   sta _env_rel,x
        lda _env_pos,x
        cmp #ENV_END
        bcs @done
        ldy _env_row,x
        lda _envelopes,y        ; the sustain step
        lsr
        lsr
        lsr
        lsr
        beq @no_sustain
        cmp _env_pos,x
        bcc @no_sustain         ; past it
        adc #0                  ; carry set: the first release step
        pha
        ; the level heard: this step's, or the one before if none of its frames
        ; have played (step 1 is always heard)
        lda _env_pos,x
        cmp #2
        bcc @heard
        ora _env_row,x
        tay
        lda _envelopes,y
        jsr _tm_env_frames
        eor _env_left,x         ; 0 if all its frames are left
        cmp #1                  ; carry clear if so
        lda _env_pos,x
        sbc #0
@heard: ora _env_row,x
        tay
        lda _envelopes,y
        and #$0F
        sta ENV_TMP
        pla
@seek:  sta _env_pos,x          ; the first release step at or below it
        cmp #ENV_END
        bcs @found
        ora _env_row,x
        tay
        lda _envelopes,y
        and #$0F
        cmp ENV_TMP
        beq @found
        bcc @found
        lda _env_pos,x          ; carry set: the next step
        adc #0
        bne @seek               ; always
@found: lda _env_rel,x
        bne @left
        lda _env_pos,x          ; the step's own frames (step 16 reads the header, as the C does)
        and #$0F
        ora _env_row,x
        tay
        lda _envelopes,y
        jsr _tm_env_frames
@left:  sta _env_left,x
@done:  rts
@no_sustain:
        lda _env_rel,x          ; a set rate: no more than that left in this step
        beq @done
        cmp _env_left,x
        bcs @done
        sta _env_left,x
        rts

; The frames of the step byte in A, for channel X. Clobbers Y.
_tm_env_frames:
        lsr
        lsr
        lsr
        lsr
        cmp #ENV_STRETCH
        beq @stretched
        tay
        lda _env_dur,y
        rts
@stretched:
        lda _env_stretch,x
        rts
