; Enkidu audio driver: TIAMAT's five channels on the NES APU.
;
;   ch0, ch1  pulse 1 and 2. tuning= sets the duty: 0 = 12.5%, 1 = 25%, 2 = 50%, 3 = 75%
;   ch2       triangle. No volume control: the envelope (and volume=) only gate it on or off
;   ch3       noise. Notes map onto the 16 noise periods; tuning=1 is the short "metallic" mode
;   ch4       DMC. Drum names trigger the ROM samples (scripts/nes_audio_tables.py); notes are
;             silent for now
;
; Drum names on ch0-ch3 play short per-frame sequences (drum_tonal, drum_noise) instead.
; Pitches come from the period table for this machine's CPU clock (NTSC, PAL or Dendy), which
; audio_init picks. Bends interpolate between neighbouring notes in 1/8 semitones, and the
; driver advances channel_ticks, as the 2600/7800 drivers do.
;
; The envelope presets (env=, src/c/envelope.h) are the 7800's 6502: update_channels starts,
; releases and cuts them (envelope.s), and envelope_tick steps them once per playback tick, so
; their times are the same at 50 Hz, where some frames run two ticks. A rest plays the last
; note (env_note) until its release ends.

        .export     _update_audio, _clear_audio, _audio_init, _envelope_tick
        .import     _channel_note, _channel_ticks
        .import     _channel_volume, _channel_bend, _channel_tuning
        .import     _envelopes, _env_dur
        .import     _env_row, _env_pos, _env_left, _env_hold, _env_rel, _env_stretch, _env_note
        .include    "nes.inc"

.ifndef MAX_CHANNELS
        .error "MAX_CHANNELS not defined, see config.mk"
.endif
.if MAX_CHANNELS <> 5
        .error "the NES driver plays 5 channels: pulse, pulse, triangle, noise, DMC"
.endif

SQ1_VOL     = $4000
SQ1_SWEEP   = $4001
SQ1_LO      = $4002
SQ1_HI      = $4003
TRI_LINEAR  = $4008
TRI_LO      = $400A
TRI_HI      = $400B
NOISE_VOL   = $400C
NOISE_LO    = $400E
NOISE_HI    = $400F
DMC_RAW     = $4011
DMC_START   = $4012
DMC_LEN     = $4013

ILT_SAMPLE_RANGE_START = $55
ENV_CHANNELS = 4            ; the DMC (ch4) plays only drums

        .zeropage
apu_on:     .res 1          ; 0 after clear_audio: the next update re-enables the channels
note:       .res 1
level:      .res 1
period:     .res 2          ; clock / (16 f): pulse period + 1, twice the triangle's
diff:       .res 2
frac:       .res 1          ; bend within a semitone, in 1/8ths
kind:       .res 1          ; drum table: 0 = tonal (pulse, triangle), NES_DRUM_COUNT = noise
period_lo:  .res 2          ; this machine's period table, less 1: (period_lo), y is note y's
period_hi:  .res 2

        .segment "BSS"
pulse_hi:   .res 2          ; last $4003/$4007 high bits: rewriting them resets the phase (a click)
tri_hi:     .res 1
tri_gate:   .res 1
env_level:  .res ENV_CHANNELS   ; each channel's envelope level at the last tick, 0..15

        .segment "AUDIO"

        .include "audio_tables.inc"

; period tables less 1, by region (REGION_NTSC, REGION_PAL, REGION_DENDY in audio_driver.h)
region_lo_lo:
        .byte <(nes_period_ntsc_lo - 1), <(nes_period_pal_lo - 1), <(nes_period_dendy_lo - 1)
region_lo_hi:
        .byte >(nes_period_ntsc_lo - 1), >(nes_period_pal_lo - 1), >(nes_period_dendy_lo - 1)
region_hi_lo:
        .byte <(nes_period_ntsc_hi - 1), <(nes_period_pal_hi - 1), <(nes_period_dendy_hi - 1)
region_hi_hi:
        .byte >(nes_period_ntsc_hi - 1), >(nes_period_pal_hi - 1), >(nes_period_dendy_hi - 1)

duty_bits:
        .byte $00, $40, $80, $C0

; Drums on the other channels, one (value, level) pair per frame. For pulse and triangle
; the value is a note; for noise, a noise period (bit 7: short mode).
drum_seq:
; tonal: kick, hihat, snare, crash, ride
t_kick:   .byte 40,15, 32,14, 26,12, 21,10, 17,8, 14,5, 12,3, 10,1
t_hihat:  .byte 84,6, 84,3, 84,1
t_snare:  .byte 45,12, 43,9, 41,6, 40,3
t_crash:  .byte 84,8, 84,7, 84,6, 84,5, 84,4, 84,3, 84,2, 84,1
t_ride:   .byte 72,9, 72,7, 72,5, 72,4, 72,2, 72,1
; noise
n_kick:   .byte 12,15, 13,11, 14,7, 15,3
n_hihat:  .byte 1,10, 1,6, 2,3
n_snare:  .byte 6,15, 6,12, 7,9, 7,6, 8,4, 8,2
n_crash:  .byte 3,12, 3,11, 3,10, 3,9, 3,8, 3,7, 3,6, 3,5, 3,4, 3,3, 3,2, 3,1
n_ride:   .byte $82,10, $82,8, $82,6, $82,5, $82,4, $82,3, $82,2, $82,1
drum_end:
.assert drum_end - drum_seq < 256, error, "drum sequences must fit an 8-bit offset"

drum_start:
        .byte t_kick - drum_seq, t_hihat - drum_seq, t_snare - drum_seq, t_crash - drum_seq, t_ride - drum_seq
        .byte n_kick - drum_seq, n_hihat - drum_seq, n_snare - drum_seq, n_crash - drum_seq, n_ride - drum_seq
drum_frames:
        .byte (t_hihat - t_kick) / 2, (t_snare - t_hihat) / 2, (t_crash - t_snare) / 2, (t_ride - t_crash) / 2, (n_kick - t_ride) / 2
        .byte (n_hihat - n_kick) / 2, (n_snare - n_hihat) / 2, (n_crash - n_snare) / 2, (n_ride - n_crash) / 2, (drum_end - n_ride) / 2

; ---------------------------------------------------------------- entry points

; void __fastcall__ audio_init(uint8_t region): pick the period table for this machine and
; center the DMC level the samples were encoded from
.proc _audio_init
        tax
        lda     region_lo_lo, x
        sta     period_lo
        lda     region_lo_hi, x
        sta     period_lo + 1
        lda     region_hi_lo, x
        sta     period_hi
        lda     region_hi_hi, x
        sta     period_hi + 1
        lda     #NES_DMC_START_LEVEL
        sta     DMC_RAW
        lda     #0
        sta     apu_on
        rts
.endproc

; void clear_audio(void): silence everything
.proc _clear_audio
        lda     #0
        sta     APU_STATUS
        sta     apu_on
        rts
.endproc

; void envelope_tick(void): step the envelopes of ch0-ch3, once per playback tick, after
; update_channels
.proc _envelope_tick
        ldx     #ENV_CHANNELS - 1
@step:
        jsr     _tm_env_step
        sta     env_level, x
        dex
        bpl     @step
        rts
.endproc

; void update_audio(void): set the APU from each channel's note, once a frame while playing
.proc _update_audio
        lda     apu_on
        bne     @on
        lda     #$0F                    ; pulses, triangle, noise (the DMC starts per drum)
        sta     APU_STATUS
        lda     #$08                    ; sweep off; negate, so low notes aren't muted
        sta     SQ1_SWEEP
        sta     SQ1_SWEEP + 4
        lda     #$FF                    ; force the period high bytes to be written,
        sta     pulse_hi                ; which loads the length counters again
        sta     pulse_hi + 1
        lda     #$08
        sta     NOISE_HI
        lda     #0
        sta     tri_gate
        lda     #1
        sta     apu_on
@on:
        ldx     #0
        jsr     pulse
        ldx     #1
        jsr     pulse
        ldx     #2
        jsr     triangle
        ldx     #3
        jsr     noise
        ldx     #4
        jmp     dmc
.endproc

; ---------------------------------------------------------------- channels (X = channel)

.proc pulse
        lda     #0
        sta     kind
        jsr     sounding
        beq     silent
        cmp     #ILT_SAMPLE_RANGE_START
        bcs     @drum
        jsr     note_period
        jsr     envelope
        jmp     @play
@drum:
        jsr     drum_step
        bcs     silent
        jsr     plain_period
@play:
        ; pulse period = clock / (16 f) - 1, raised by octaves until it fits 11 bits
        lda     period
        bne     @dec
        dec     period + 1
@dec:
        dec     period
@octave:
        lda     period + 1
        cmp     #$08
        bcc     @write
        lsr     period + 1
        ror     period
        jmp     @octave
@write:
        txa
        asl
        asl
        tay                             ; register offset: 0 or 4
        lda     _channel_tuning, x
        and     #3
        stx     note                    ; (note is free now)
        tax
        lda     duty_bits, x
        ldx     note
        ora     #$30                    ; length counter halted, constant volume
        ora     level
        sta     SQ1_VOL, y
        lda     period
        sta     SQ1_LO, y
        lda     period + 1
        cmp     pulse_hi, x
        beq     @done
        sta     pulse_hi, x
        ora     #$08
        sta     SQ1_HI, y
@done:
        rts
silent:
        txa
        asl
        asl
        tay
        lda     #$30
        sta     SQ1_VOL, y
        rts
.endproc

.proc triangle
        lda     #0
        sta     kind
        jsr     sounding
        beq     @off
        cmp     #ILT_SAMPLE_RANGE_START
        bcs     @drum
        jsr     note_period
        jsr     envelope
        jmp     @play
@drum:
        jsr     drum_step
        bcs     @off
        jsr     plain_period
@play:
        lda     level
        beq     @off
        ; triangle period = clock / (32 f) - 1
        lsr     period + 1
        ror     period
        lda     period
        bne     @dec
        dec     period + 1
@dec:
        dec     period
        lda     #$FF                    ; linear counter reloads 127 every quarter frame
        sta     TRI_LINEAR
        lda     period
        sta     TRI_LO
        lda     period + 1
        ldy     tri_gate
        beq     @load
        cmp     tri_hi
        beq     @done
@load:
        sta     tri_hi
        ora     #$08
        sta     TRI_HI
        lda     #1
        sta     tri_gate
@done:
        rts
@off:
        lda     #$80                    ; linear counter reloads 0: stops where it is, no pop
        sta     TRI_LINEAR
        lda     #0
        sta     tri_gate
        rts
.endproc

.proc noise
        lda     #NES_DRUM_COUNT
        sta     kind
        jsr     sounding
        beq     @silent
        cmp     #ILT_SAMPLE_RANGE_START
        bcs     @drum
        ; period index = 15 - (note - 1) * 3 / 16: low notes rumble, high notes hiss
        sec
        sbc     #1
        sta     note
        asl
        clc
        adc     note
        lsr
        lsr
        lsr
        lsr
        eor     #$0F
        sta     note
        lda     _channel_tuning, x
        lsr
        lda     #0
        ror                             ; tuning bit 0 -> mode bit 7
        ora     note
        sta     note
        jsr     envelope
        jmp     @play
@drum:
        jsr     drum_step
        bcs     @silent
@play:
        lda     level
        ora     #$30
        sta     NOISE_VOL
        lda     note
        sta     NOISE_LO
        rts
@silent:
        lda     #$30
        sta     NOISE_VOL
        rts
.endproc

.proc dmc
        lda     _channel_note, x
        sec
        sbc     #ILT_SAMPLE_RANGE_START
        bcc     @done                   ; a rest or a note: nothing (a sample plays out)
        cmp     #NES_DRUM_COUNT
        bcs     @done
        tay
        lda     _channel_ticks, x
        bne     @tick                   ; triggered on the note's first frame
        lda     _channel_volume, x
        beq     @tick
        lda     #$0F                    ; stop the last sample, then start this one
        sta     APU_STATUS
        lda     #NES_DMC_RATE
        sta     DMC_FREQ
        lda     nes_dmc_address, y
        sta     DMC_START
        lda     nes_dmc_length, y
        sta     DMC_LEN
        lda     #$1F
        sta     APU_STATUS
@tick:
        jmp     next_tick
@done:
        rts
.endproc

; ---------------------------------------------------------------- helpers

; A = a note 1..84, X = channel: period = the note's period bent by channel_bend
.proc note_period
        sta     note
        lda     _channel_bend, x
        and     #7
        sta     frac
        lda     _channel_bend, x
        cmp     #$80                    ; arithmetic shift: whole semitones
        ror
        cmp     #$80
        ror
        cmp     #$80
        ror
        clc
        adc     note
        bmi     @low
        beq     @low
        cmp     #NES_NOTE_COUNT + 1
        bcc     @in_range
        lda     #NES_NOTE_COUNT
        bne     @clamped
@low:
        lda     #1
@clamped:
        ldy     #0
        sty     frac
@in_range:
        sta     note
        tay
        lda     (period_lo), y
        sta     period
        lda     (period_hi), y
        sta     period + 1
        lda     frac
        beq     @done
        ; move frac/8 of the way to the next note: period -= (P[n] - P[n+1]) * frac / 8
        iny
        sec
        lda     period
        sbc     (period_lo), y
        sta     diff
        lda     period + 1
        sbc     (period_hi), y
        sta     diff + 1
        lda     #0
        sta     note                    ; product, low byte (note is free now)
        sta     level                   ; product, high byte (set by envelope later)
        ldy     frac
@mul:
        clc
        lda     note
        adc     diff
        sta     note
        lda     level
        adc     diff + 1
        sta     level
        dey
        bne     @mul
        lsr     level
        ror     note
        lsr     level
        ror     note
        lsr     level
        ror     note
        sec
        lda     period
        sbc     note
        sta     period
        lda     period + 1
        sbc     level
        sta     period + 1
@done:
        rts
.endproc

; note = a note 1..84: period = its unbent period
.proc plain_period
        ldy     note
        lda     (period_lo), y
        sta     period
        lda     (period_hi), y
        sta     period + 1
        rts
.endproc

; X = channel: A = the note sounding, or 0 (Z set) for silence: channel_note, or on a rest
; the last note while its release lasts
.proc sounding
        lda     _channel_note, x
        bne     @done
        lda     _env_pos, x
        cmp     #ENV_END
        lda     #0
        bcs     @done                   ; released, or cut
        lda     _env_note, x
@done:
        rts
.endproc

; X = channel: level = the envelope at the last tick, scaled by volume; advances the tick
.proc envelope
        lda     env_level, x
        jsr     scale_volume
        sta     level
        jmp     next_tick
.endproc

; X = channel: _tm_env_step, the level of an envelope preset this tick (envelope_tick)
        .include    "../a78/envelope_step.inc"

; A = a drum code (>= ILT_SAMPLE_RANGE_START), X = channel, kind = table:
; carry clear with note and level for this frame, or carry set when the drum is over
.proc drum_step
        sec
        sbc     #ILT_SAMPLE_RANGE_START
        cmp     #NES_DRUM_COUNT
        bcs     @over                   ; no sound for codes past the named drums
        clc
        adc     kind
        tay
        lda     _channel_ticks, x
        cmp     drum_frames, y
        bcs     @over
        asl
        adc     drum_start, y           ; carry is clear (ticks < 128)
        tay
        lda     drum_seq, y
        sta     note
        lda     drum_seq + 1, y
        jsr     scale_volume
        sta     level
        jsr     next_tick
        clc
        rts
@over:
        sec
        rts
.endproc

; A = a level 0..15, X = channel: A = level * (volume + 1) / 16
.proc scale_volume
        sta     diff
        ldy     _channel_volume, x
        iny
        lda     #0
        clc
@add:
        adc     diff                    ; at most 15 * 16: no carry
        dey
        bne     @add
        lsr
        lsr
        lsr
        lsr
        rts
.endproc

; X = channel: channel_ticks + 1, holding at 255
.proc next_tick
        lda     _channel_ticks, x
        cmp     #$FF
        beq     @hold
        inc     _channel_ticks, x
@hold:
        rts
.endproc
