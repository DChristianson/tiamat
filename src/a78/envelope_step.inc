; One frame of an envelope preset (env=): the 6502 copy of envelope_step() in
; src/c/envelope_step.c, which it must match step for step; make test-env runs it in
; the 2600 ROM src/a26_demos/envtest.s against the C one. See src/c/envelope.h for
; the table and the state, which update_channels sets at each note and rest.
;
; The includer provides _envelopes (16 rows of 16 bytes), _env_dur (16 bytes) and the
; per-channel arrays _env_row, _env_pos, _env_left, _env_hold, _env_rel and
; _env_stretch, indexed by X.
;
; X = channel. Returns the level, 0..15, in A. Keeps X, clobbers Y.

ENV_END = 16                    ; envelope.h
ENV_STRETCH = 15

_tm_env_step:
        lda _env_pos,x
        cmp #ENV_END
        bcs @silent
        ora _env_row,x          ; the step's index, row * 16 + pos
        tay
        lda _envelopes,y
        pha                     ; the level, in the low nibble
        lda _env_pos,x
        cmp _env_hold,x
        beq @done               ; held on the sustain step
        dec _env_left,x
        bne @done
        inc _env_pos,x          ; the next step
        lda _env_pos,x
        cmp #ENV_END
        bcs @done
        lda _env_rel,x          ; released at a set rate
        bne @frames
        lda _envelopes+1,y      ; or the step's own length
        lsr
        lsr
        lsr
        lsr
        cmp #ENV_STRETCH
        bne @code
        lda _env_stretch,x      ; 1..128
        bne @frames             ; always
@code:  tay
        lda _env_dur,y
@frames:
        sta _env_left,x
@done:  pla
        and #$0F
        rts
@silent:
        lda #0
        rts
