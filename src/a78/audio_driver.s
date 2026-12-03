
        .include "atari7800.inc"

        .export         _update_audio
        .export         _clear_audio
        .import         _channel_note
        .import         _channel_tuning
        .import         _channel_ticks
        .import         _channel_decay_shift
        .import         _channel_bend
        .import         _channel_volume
        .import         _audq0
        .import         _audq1
        .import         _audfq0
        .import         _audfq1
        .import         _audf0
        .import         _audf1

        .zeropage

bend_freq:  .res 1             ; bent period, AUDF and fraction
bend_fraq:  .res 1
bend_steps: .res 1             ; 1/8 semitones above the note below
bend_temp:  .res 1

; TODO: remove
audcx = AUDC0
audvx = AUDV0
audfx = AUDF0

        .rodata

; This routine clears audio state
_clear_audio:
    lda #0
    sta AUDC0
    sta AUDC1
    rts

; This routine computes the desired channel state for the upcoming frame and stores
; it in shadow locations; the NMI handler later flushes those values into the TIA.

_update_audio:
; Channel 1 update: convert the current note index into a TIA channel setting.
; If the channel is not resting and is not in sample mode, the code chooses a
; tuning variant (flat or ring) and prepares the channel state for the NMI flush.
    ldy _channel_note+1
    beq _tm_play_rest_1
    cpy #NOTE_SAMPLE
    bmi :+
    jmp _tm_play_sample_1
:
    lda _channel_bend+1
    beq :+
    jmp _tm_bend_1
:   lda SCALE_AUDCX_TIUNA,y
    sta audcx+1
    ; select tuning channel 1
    ldx _channel_tuning+1
    beq :+
    jmp _tm_flat_tuning_1
:   jmp _tm_ring_tuning_1
_tm_play_rest_1:
    sty audvx+1
_tm_update_note_0:
    ldy _channel_note
    beq _tm_play_rest_0
    cpy #NOTE_SAMPLE
    bmi :+
    jmp _tm_play_sample_0
:
    lda _channel_bend
    beq :+
    jmp _tm_bend_0
:   lda SCALE_AUDCX_TIUNA,y
    sta audcx
    ; select tuning channel 0
    ldx _channel_tuning
    beq :+
    jmp _tm_flat_tuning_0
:   jmp _tm_ring_tuning_0
_tm_play_rest_0:
    sty audvx
    rts

_tm_play_sample_1:
    ; TODO: need a countdown timer
    lda SAMPLE_OFFSET_TABLE,y
    clc
    adc _channel_ticks+1
    tay
    lda SAMPLE_FX_TABLE,y
    cmp #$ff
    beq _tm_play_rest_1
    sta _audf1
    lda #0
    sta _audq1
    sta _audfq1
    lda SAMPLE_CXVX_TABLE,y
    pha
    ldx #1
    jsr _tm_volume
    sta audvx+1
    pla
    lsr
    lsr
    lsr
    lsr
    sta audcx+1
    inc _channel_ticks+1
    jmp _tm_update_note_0

_tm_play_sample_0:
    lda SAMPLE_OFFSET_TABLE,y
    clc
    adc _channel_ticks
    tay
    lda SAMPLE_FX_TABLE,y
    cmp #$ff
    beq _tm_play_rest_0
    sta _audf0
    lda #0
    sta _audq0
    sta _audfq0
    lda SAMPLE_CXVX_TABLE,y
    pha
    ldx #0
    jsr _tm_volume
    sta audvx
    pla
    lsr
    lsr
    lsr
    lsr
    sta audcx
    inc _channel_ticks
    rts

; Flat tuning is realized by setting an integer frequency
; with no _audfq duty cycle
_tm_flat_tuning_1:
    lda #128
    clc
    adc SCALE_FRAQ_TIUNA,y ; force a carry set depending on SCALE_FRAQ_TIUNA
    lda #0
    sta _audq1
    sta _audfq1
    adc SCALE_AUDFX_TIUNA,y
    sta _audf1
    jmp _tm_adsr_1

; Flat tuning is realized by setting an integer frequency
; with no _audfq duty cycle
_tm_flat_tuning_0:
    lda #128
    clc
    adc SCALE_FRAQ_TIUNA,y ; force a carry set depending on SCALE_FRAQ_TIUNA
    lda #0
    sta _audq0
    sta _audfq0
    adc SCALE_AUDFX_TIUNA,y
    sta _audf0
    jmp _tm_adsr_0

; Ring tuning is a fractional-frequency + base-frequency combination. The
; fractional part is stored in _audfq1 while the integer frequency remains in
; _audf1. The ADSR value then establishes the effective output level, which is
; how the TIA's duty-like on/off shape is perceived in the generated tone.
_tm_ring_tuning_1:
    lda SCALE_FRAQ_TIUNA,y     ; OP=$79 CYC=4 SUM=32
    sta _audfq1
    lda SCALE_AUDFX_TIUNA,y    ; OP=$79 CYC=4 SUM=40
    sta _audf1
_tm_adsr_1:
    ; update adsr
    lda _channel_ticks+1
    ldx _channel_decay_shift+1
    jsr _tm_adsr_index
    lda BASIC_ADSR,y
    ldx #1
    jsr _tm_volume
    sta audvx+1
    inc _channel_ticks+1
    bne :+
    dec _channel_ticks+1      ; hold at 255 rather than wrap
:   jmp _tm_update_note_0

; Channel 0 uses the same pattern as channel 1. The tuning code updates the
; fractional and integer frequency shadow registers, then writes a volume/ADSR
; value so the duty-like signal can be heard with the intended prominence.
_tm_ring_tuning_0:
    lda SCALE_FRAQ_TIUNA,y     ; OP=$79 CYC=4 SUM=32
    sta _audfq0
    lda SCALE_AUDFX_TIUNA,y    ; OP=$79 CYC=4 SUM=40
    sta _audf0
_tm_adsr_0:
    ; update adsr
    lda _channel_ticks
    ldx _channel_decay_shift
    jsr _tm_adsr_index
    lda BASIC_ADSR,y
    ldx #0
    jsr _tm_volume
    sta audvx
    inc _channel_ticks
    bne :+
    dec _channel_ticks        ; hold at 255 rather than wrap
:   rts

; Bent notes: _tm_bend replaces the table lookups, then this is the same as the flat
; and ring tuning above.
_tm_bend_1:
    jsr _tm_bend
    lda SCALE_AUDCX_TIUNA,y
    sta audcx+1
    lda bend_fraq
    ldx _channel_tuning+1
    bne @flat
    sta _audfq1
    lda bend_freq
    sta _audf1
    jmp _tm_adsr_1
@flat:
    asl                       ; carry set if the fraction rounds up
    lda #0
    sta _audq1
    sta _audfq1
    adc bend_freq
    sta _audf1
    jmp _tm_adsr_1

; Bent notes: _tm_bend replaces the table lookups, then this is the same as the flat
; and ring tuning above.
_tm_bend_0:
    jsr _tm_bend
    lda SCALE_AUDCX_TIUNA,y
    sta audcx
    lda bend_fraq
    ldx _channel_tuning
    bne @flat
    sta _audfq0
    lda bend_freq
    sta _audf0
    jmp _tm_adsr_0
@flat:
    asl                       ; carry set if the fraction rounds up
    lda #0
    sta _audq0
    sta _audfq0
    adc bend_freq
    sta _audf0
    jmp _tm_adsr_0

; Bend a note. Y = note, A = bend in 1/8 semitones, signed. Returns the semitone at or
; below the target in Y, and its period less 0..7 eighths of a semitone in
; bend_freq/bend_fraq. Clamped to the first and last notes. Clobbers A, X.
_tm_bend:
    sta bend_temp
    and #7
    sta bend_steps
    sty bend_freq
    lda bend_temp
    .repeat 3                 ; whole semitones, rounded down
    cmp #$80
    ror
    .endrepeat
    clc
    adc bend_freq
    bmi @low
    beq @low
    cmp #NOTE_SAMPLE
    bcc @note
    lda #NOTE_SAMPLE - 1
    bne @clamp                ; always
@low:
    lda #NOTE_C_1
@clamp:
    ldx #0
    stx bend_steps
@note:
    tay
    lda #0
    sta bend_temp             ; high byte of delta * steps / 8, low byte in A
    .repeat 3
    lsr bend_steps
    bcc :+
    clc
    adc SCALE_DELTALO_TIUNA,y
    tax
    lda bend_temp
    adc SCALE_DELTAHI_TIUNA,y
    sta bend_temp
    txa
:   lsr bend_temp
    ror
    .endrepeat
    sta bend_fraq
    sec
    lda SCALE_FRAQ_TIUNA,y
    sbc bend_fraq
    sta bend_fraq
    lda SCALE_AUDFX_TIUNA,y
    sbc bend_temp
    sta bend_freq
    rts

; Scale a level by the channel volume. A = level in the low nibble, high nibble ignored, X = channel.
; Returns AUDV in A; clobbers X.
_tm_volume:
    asl
    asl
    asl
    asl
    ora _channel_volume,x
    tax
    lda VOLUME_TABLE,x
    rts

; Envelope index for a note: A = ticks since the note started, X = decay shift
; (set per note by update_channels, see ADSR_* in tiamat.h). The attack steps
; play one per frame; the decay steps advance once every 2^X frames so long
; notes decay over their whole length. Clamped to the last table entry so a
; long note never reads past BASIC_ADSR. Returns the index in Y; clobbers A, X.
_tm_adsr_index:
    cmp #ADSR_ATTACK_TICKS
    bcc @done                 ; attack: one step per frame
    sbc #ADSR_ATTACK_TICKS    ; carry is set
    cpx #0
    beq @add
@shift:
    lsr
    dex
    bne @shift
@add:
    clc
    adc #ADSR_ATTACK_TICKS
    cmp #ADSR_LAST
    bcc @done
    lda #ADSR_LAST
@done:
    tay
    rts

        .segment "AUDIO_DATA"
        .align 256

NOTE____ = 0
NOTE_C_1 = 1
NOTE_Cs1 = 2
NOTE_D_1 = 3
NOTE_Ds1 = 4
NOTE_E_1 = 5
NOTE_F_1 = 6
NOTE_Fs1 = 7
NOTE_G_1 = 8
NOTE_Gs1 = 9
NOTE_A_1 = 10
NOTE_As1 = 11
NOTE_B_1 = 12
NOTE_C_2 = 13
NOTE_Cs2 = 14
NOTE_D_2 = 15
NOTE_Ds2 = 16
NOTE_E_2 = 17
NOTE_F_2 = 18
NOTE_Fs2 = 19
NOTE_G_2 = 20
NOTE_Gs2 = 21
NOTE_A_2 = 22
NOTE_As2 = 23
NOTE_B_2 = 24
NOTE_C_3 = 25
NOTE_Cs3 = 26
NOTE_D_3 = 27
NOTE_Ds3 = 28
NOTE_E_3 = 29
NOTE_F_3 = 30
NOTE_Fs3 = 31
NOTE_G_3 = 32
NOTE_Gs3 = 33
NOTE_A_3 = 34
NOTE_As3 = 35
NOTE_B_3 = 36
NOTE_C_4 = 37
NOTE_Cs4 = 38
NOTE_D_4 = 39
NOTE_Ds4 = 40
NOTE_E_4 = 41
NOTE_F_4 = 42
NOTE_Fs4 = 43
NOTE_G_4 = 44
NOTE_Gs4 = 45
NOTE_A_4 = 46
NOTE_As4 = 47
NOTE_B_4 = 48
NOTE_C_5 = 49
NOTE_Cs5 = 50
NOTE_D_5 = 51
NOTE_Ds5 = 52
NOTE_E_5 = 53
NOTE_F_5 = 54
NOTE_Fs5 = 55
NOTE_G_5 = 56
NOTE_Gs5 = 57
NOTE_A_5 = 58
NOTE_As5 = 59
NOTE_B_5 = 60
NOTE_C_6 = 61
NOTE_Cs6 = 62
NOTE_D_6 = 63
NOTE_Ds6 = 64
NOTE_E_6 = 65
NOTE_F_6 = 66
NOTE_Fs6 = 67
NOTE_G_6 = 68
NOTE_Gs6 = 69
NOTE_A_6 = 70
NOTE_As6 = 71
NOTE_B_6 = 72
NOTE_C_7 = 73
NOTE_Cs7 = 74
NOTE_D_7 = 75
NOTE_Ds7 = 76
NOTE_E_7 = 77
NOTE_F_7 = 78
NOTE_Fs7 = 79
NOTE_G_7 = 80
NOTE_Gs7 = 81
NOTE_A_7 = 82
NOTE_As7 = 83
NOTE_B_7 = 84
; specials
NOTE_SAMPLE = 85
NOTE_KICK  = 85
NOTE_HIHAT = 86
NOTE_SNARE = 87
NOTE_DHA = 88
NOTE_DHIN = 89
NOTE_NA = 90
NOTE_TI = 91
NOTE_TUN = 92
NOTE_TE = 93

_SCALE_AUDCX_TIUNA:
SCALE_AUDCX_TIUNA = _SCALE_AUDCX_TIUNA - 1
    .byte 6 ; C_1 (0)
    .byte 6 ; C#1 (1)
    .byte 6 ; D_1 (2)
    .byte 6 ; D#1 (3)
    .byte 6 ; E_1 (4)
    .byte 6 ; F_1 (5)
    .byte 6 ; F#1 (6)
    .byte 6 ; G_1 (7)
    .byte 6 ; G#1 (8)
    .byte 6 ; A_1 (9)
    .byte 6 ; A#1 (10)
    .byte 6 ; B_1 (11)
    .byte 6 ; C_2 (12)
    .byte 6 ; C#2 (13)
    .byte 6 ; D_2 (14)
    .byte 6 ; D#2 (15)
    .byte 6 ; E_2 (16)
    .byte 6 ; F_2 (17)
    .byte 6 ; F#2 (18)
    .byte 6 ; G_2 (19)
    .byte 6 ; G#2 (20)
    .byte 6 ; A_2 (21)
    .byte 6 ; A#2 (22)
    .byte 6 ; B_2 (23)
    .byte 6 ; C_3 (24)
    .byte 6 ; C#3 (25)
    .byte 6 ; D_3 (26)
    .byte 6 ; D#3 (27)
    .byte 12 ; E_3 (28)
    .byte 12 ; F_3 (29)
    .byte 12 ; F#3 (30)
    .byte 12 ; G_3 (31)
    .byte 12 ; G#3 (32)
    .byte 12 ; A_3 (33)
    .byte 12 ; A#3 (34)
    .byte 12 ; B_3 (35)
    .byte 12 ; C_4 (36)
    .byte 12 ; C#4 (37)
    .byte 12 ; D_4 (38)
    .byte 12 ; D#4 (39)
    .byte 12 ; E_4 (40)
    .byte 12 ; F_4 (41)
    .byte 12 ; F#4 (42)
    .byte 12 ; G_4 (43)
    .byte 12 ; G#4 (44)
    .byte 12 ; A_4 (45)
    .byte 12 ; A#4 (46)
    .byte 4 ; B_4 (47)
    .byte 4 ; C_5 (48)
    .byte 4 ; C#5 (49)
    .byte 4 ; D_5 (50)
    .byte 4 ; D#5 (51)
    .byte 4 ; E_5 (52)
    .byte 4 ; F_5 (53)
    .byte 4 ; F#5 (54)
    .byte 4 ; G_5 (55)
    .byte 4 ; G#5 (56)
    .byte 4 ; A_5 (57)
    .byte 4 ; A#5 (58)
    .byte 4 ; B_5 (59)
    .byte 4 ; C_6 (60)
    .byte 4 ; C#6 (61)
    .byte 4 ; D_6 (62)
    .byte 4 ; D#6 (63)
    .byte 4 ; E_6 (64)
    .byte 4 ; F_6 (65)
    .byte 4 ; F#6 (66)
    .byte 4 ; G_6 (67)
    .byte 4 ; G#6 (68)
    .byte 4 ; A_6 (69)
    .byte 4 ; A#6 (70)
    .byte 4 ; B_6 (71)
    .byte 4 ; C_7 (72)
    .byte 4 ; C#7 (73)
    .byte 4 ; D_7 (74)
    .byte 4 ; D#7 (75)
    .byte 4 ; E_7 (76)
    .byte 4 ; F_7 (77)
    .byte 4 ; F#7 (78)
    .byte 4 ; G_7 (79)
    .byte 4 ; G#7 (80)
    .byte 4 ; A_7 (81)
    .byte 4 ; A#7 (82)
    .byte 4 ; B_7 (83)
; specials
    .byte 15 ; KICK
    .byte 8  ; HIHAT
    .byte 8  ; SNARE


_SCALE_AUDFX_TIUNA:
SCALE_AUDFX_TIUNA = _SCALE_AUDFX_TIUNA - 1
    .byte 29 ; C_1 (0)
    .byte 28 ; C#1 (1)
    .byte 26 ; D_1 (2)
    .byte 25 ; D#1 (3)
    .byte 23 ; E_1 (4)
    .byte 22 ; F_1 (5)
    .byte 20 ; F#1 (6)
    .byte 19 ; G_1 (7)
    .byte 18 ; G#1 (8)
    .byte 17 ; A_1 (9)
    .byte 16 ; A#1 (10)
    .byte 15 ; B_1 (11)
    .byte 14 ; C_2 (12)
    .byte 13 ; C#2 (13)
    .byte 12 ; D_2 (14)
    .byte 12 ; D#2 (15)
    .byte 11 ; E_2 (16)
    .byte 10 ; F_2 (17)
    .byte 9 ; F#2 (18)
    .byte 9 ; G_2 (19)
    .byte 8 ; G#2 (20)
    .byte 8 ; A_2 (21)
    .byte 7 ; A#2 (22)
    .byte 7 ; B_2 (23)
    .byte 6 ; C_3 (24)
    .byte 6 ; C#3 (25)
    .byte 5 ; D_3 (26)
    .byte 5 ; D#3 (27)
    .byte 30 ; E_3 (28)
    .byte 28 ; F_3 (29)
    .byte 27 ; F#3 (30)
    .byte 25 ; G_3 (31)
    .byte 24 ; G#3 (32)
    .byte 22 ; A_3 (33)
    .byte 21 ; A#3 (34)
    .byte 20 ; B_3 (35)
    .byte 19 ; C_4 (36)
    .byte 17 ; C#4 (37)
    .byte 16 ; D_4 (38)
    .byte 15 ; D#4 (39)
    .byte 14 ; E_4 (40)
    .byte 13 ; F_4 (41)
    .byte 13 ; F#4 (42)
    .byte 12 ; G_4 (43)
    .byte 11 ; G#4 (44)
    .byte 10 ; A_4 (45)
    .byte 10 ; A#4 (46)
    .byte 30 ; B_4 (47)
    .byte 29 ; C_5 (48)
    .byte 27 ; C#5 (49)
    .byte 25 ; D_5 (50)
    .byte 24 ; D#5 (51)
    .byte 22 ; E_5 (52)
    .byte 21 ; F_5 (53)
    .byte 20 ; F#5 (54)
    .byte 19 ; G_5 (55)
    .byte 17 ; G#5 (56)
    .byte 16 ; A_5 (57)
    .byte 15 ; A#5 (58)
    .byte 14 ; B_5 (59)
    .byte 14 ; C_6 (60)
    .byte 13 ; C#6 (61)
    .byte 12 ; D_6 (62)
    .byte 11 ; D#6 (63)
    .byte 10 ; E_6 (64)
    .byte 10 ; F_6 (65)
    .byte 9 ; F#6 (66)
    .byte 9 ; G_6 (67)
    .byte 8 ; G#6 (68)
    .byte 7 ; A_6 (69)
    .byte 7 ; A#6 (70)
    .byte 6 ; B_6 (71)
    .byte 6 ; C_7 (72)
    .byte 6 ; C#7 (73)
    .byte 5 ; D_7 (74)
    .byte 5 ; D#7 (75)
    .byte 4 ; E_7 (76)
    .byte 4 ; F_7 (77)
    .byte 4 ; F#7 (78)
    .byte 4 ; G_7 (79)
    .byte 3 ; G#7 (80)
    .byte 3 ; A_7 (81)
    .byte 3 ; A#7 (82)
    .byte 2 ; B_7 (83)
; specials 
    .byte 30 ; kick
    .byte 0  ; hihat
    .byte 8  ; snare

_SCALE_FRAQ_TIUNA:
SCALE_FRAQ_TIUNA = _SCALE_FRAQ_TIUNA - 1
    .byte 248 ; C_1 (0)
    .byte 59 ; C#1 (1)
    .byte 151 ; D_1 (2)
    .byte 11 ; D#1 (3)
    .byte 149 ; E_1 (4)
    .byte 51 ; F_1 (5)
    .byte 230 ; F#1 (6)
    .byte 171 ; G_1 (7)
    .byte 130 ; G#1 (8)
    .byte 106 ; A_1 (9)
    .byte 97 ; A#1 (10)
    .byte 104 ; B_1 (11)
    .byte 124 ; C_2 (12)
    .byte 157 ; C#2 (13)
    .byte 203 ; D_2 (14)
    .byte 5 ; D#2 (15)
    .byte 74 ; E_2 (16)
    .byte 153 ; F_2 (17)
    .byte 243 ; F#2 (18)
    .byte 85 ; G_2 (19)
    .byte 193 ; G#2 (20)
    .byte 53 ; A_2 (21)
    .byte 176 ; A#2 (22)
    .byte 52 ; B_2 (23)
    .byte 190 ; C_3 (24)
    .byte 78 ; C#3 (25)
    .byte 229 ; D_3 (26)
    .byte 130 ; D#3 (27)
    .byte 192 ; E_3 (28)
    .byte 248 ; F_3 (29)
    .byte 73 ; F#3 (30)
    .byte 179 ; G_3 (31)
    .byte 51 ; G#3 (32)
    .byte 201 ; A_3 (33)
    .byte 115 ; A#3 (34)
    .byte 49 ; B_3 (35)
    .byte 0 ; C_4 (36)
    .byte 225 ; C#4 (37)
    .byte 210 ; D_4 (38)
    .byte 209 ; D#4 (39)
    .byte 224 ; E_4 (40)
    .byte 252 ; F_4 (41)
    .byte 36 ; F#4 (42)
    .byte 89 ; G_4 (43)
    .byte 153 ; G#4 (44)
    .byte 228 ; A_4 (45)
    .byte 57 ; A#4 (46)
    .byte 201 ; B_4 (47)
    .byte 1 ; C_5 (48)
    .byte 81 ; C#5 (49)
    .byte 187 ; D_5 (50)
    .byte 58 ; D#5 (51)
    .byte 208 ; E_5 (52)
    .byte 122 ; F_5 (53)
    .byte 55 ; F#5 (54)
    .byte 6 ; G_5 (55)
    .byte 230 ; G#5 (56)
    .byte 215 ; A_5 (57)
    .byte 214 ; A#5 (58)
    .byte 228 ; B_5 (59)
    .byte 0 ; C_6 (60)
    .byte 40 ; C#6 (61)
    .byte 93 ; D_6 (62)
    .byte 157 ; D#6 (63)
    .byte 232 ; E_6 (64)
    .byte 61 ; F_6 (65)
    .byte 155 ; F#6 (66)
    .byte 3 ; G_6 (67)
    .byte 115 ; G#6 (68)
    .byte 235 ; A_6 (69)
    .byte 107 ; A#6 (70)
    .byte 242 ; B_6 (71)
    .byte 128 ; C_7 (72)
    .byte 20 ; C#7 (73)
    .byte 174 ; D_7 (74)
    .byte 78 ; D#7 (75)
    .byte 244 ; E_7 (76)
    .byte 158 ; F_7 (77)
    .byte 77 ; F#7 (78)
    .byte 1 ; G_7 (79)
    .byte 185 ; G#7 (80)
    .byte 117 ; A_7 (81)
    .byte 53 ; A#7 (82)
    .byte 249 ; B_7 (83)
; specials 
    .byte 0 ; kick
    .byte 0 ; hihat
    .byte 0 ; snare
    .byte 0 ; dha
    .byte 0 ; dhin
    .byte 0 ; na
    .byte 0 ; ti
    .byte 0 ; tun
    .byte 0 ; te

; indexed by the raw note number (NOTE_SAMPLE..), so the label sits NOTE_SAMPLE
; bytes before the table
_SAMPLE_OFFSET_TABLE:
SAMPLE_OFFSET_TABLE = _SAMPLE_OFFSET_TABLE - NOTE_SAMPLE
    .byte SAMPLE_KICK
    .byte SAMPLE_HIHAT
    .byte SAMPLE_SNARE
    .byte SAMPLE_DHA
    .byte SAMPLE_DHIN
    .byte SAMPLE_NA
    .byte SAMPLE_TI
    .byte SAMPLE_TUN
    .byte SAMPLE_TE

    .align 256

SAMPLE_FX_TABLE:
SAMPLE_KICK = * - SAMPLE_FX_TABLE
    ; using BBSoundTest BASSBUMP
    .byte $1b
    .byte $0f
    .byte $07
    .byte $0f
    .byte $0f
    .byte $0f
    .byte $07
    .byte $0f
    .byte $1b
    .byte $0f
    .byte $0f
    .byte $07
    .byte $0f
    .byte $FF
SAMPLE_HIHAT= * - SAMPLE_FX_TABLE
    ; BBSoundTest POOF2
    .byte $0a
    .byte $12
    .byte $09
    .byte $11
    .byte $08
    .byte $10
    .byte $07
    .byte $0F
    .byte $06
    .byte $0E
    .byte $05
    .byte $0D
    .byte $FF
SAMPLE_SNARE = * - SAMPLE_FX_TABLE
     ; BBSoundTest POOF1
    .byte $07
    .byte $07
    .byte $07
    .byte $09
    .byte $0c
    .byte $09
    .byte $0c
    .byte $09
    .byte $0d
    .byte $0e
    .byte $09
    .byte $09
    .byte $FF
SAMPLE_DHA = * - SAMPLE_FX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $0f,  $0f,  $0f,  $0f,  $0f,  $0f,  $0f,  $12
    .byte $0f,  $0f,  $0f,  $0f,  $0f,  $0f,  $0f,  $12
    .byte $0f,  $0f,  $0f,  $0f,  $0f,  $0f,  $0f, $0f
    .byte $0f,  $0f,  $0f,  $0f,  $0f,  $0f,  $0f,  $0f
    .byte $0f,  $0f,  $0f,  $0f,  $0f,  $0f,  $0f,  $0f
    .byte $0f,  $0f,  $0f,  $ff                  
SAMPLE_DHIN = * - SAMPLE_FX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $03,  $0a,  $0f,  $0f,  $12,  $0f,  $0f,  $0f
    .byte $0f,  $0a,  $12,  $0a,  $0a,  $12,  $12,  $12
    .byte $12,  $12,  $12,  $12,  $12,  $12,  $12,  $0f
    .byte $12,  $12,  $0f,  $12,  $12,  $0f,  $12,  $12
    .byte $0f,  $12,  $12,  $0f,  $12,  $12,  $0f,  $0f
    .byte $12,  $0f,  $0f,  $0f,  $0f,  $0f,  $0f,  $0f
    .byte $0f,  $0f,  $1e,  $ff
SAMPLE_NA = * - SAMPLE_FX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $12,  $12,  $1e,  $12,  $12,  $0f,  $12,  $12
    .byte $12,  $12,  $12,  $12,  $12,  $12,  $12,  $12
    .byte $12,  $12,  $12,  $12,  $12,  $12,  $12,  $12
    .byte $12,  $0f,  $0f,  $12,  $0f,  $0f,  $12,  $0f
    .byte $1e,  $ff
SAMPLE_TI = * - SAMPLE_FX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $1b,  $17,  $1e,  $1e,  $1e, $1e,  $1e,  $0f
    .byte $1e,  $1e,  $1e, $ff
SAMPLE_TUN = * - SAMPLE_FX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $04,  $16,  $10,  $10,  $10,  $12,  $10,  $10
    .byte $10,  $10,  $0a,  $10,  $10,  $10,  $10,  $1c
    .byte $10,  $10,  $10,  $10,  $17,  $10,  $10,  $10
    .byte $10,  $10,  $10,  $ff
SAMPLE_TE = * - SAMPLE_FX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $14,  $1f,  $ff

SAMPLE_CXVX_TABLE:
SAMPLE_KICK_CXVX = * - SAMPLE_CXVX_TABLE
    ; BBSoundTest BASSBUMP
    .byte $cf
    .byte $6c
    .byte $6e
    .byte $6f
    .byte $6f
    .byte $6f
    .byte $66
    .byte $6f
    .byte $c4
    .byte $65
    .byte $66
    .byte $61
    .byte $63
    .byte $FF
SAMPLE_HIHAT_CXVX = * - SAMPLE_CXVX_TABLE
    ; BBSoundTest POOF2
    .byte $84
    .byte $86
    .byte $88
    .byte $88
    .byte $8a
    .byte $8a
    .byte $8a
    .byte $8a
    .byte $88
    .byte $86
    .byte $84
    .byte $82
    .byte $FF
SAMPLE_SNARE_CXVX = * - SAMPLE_CXVX_TABLE
     ; BBSoundTest POOF1
    .byte $84
    .byte $86
    .byte $88
    .byte $88
    .byte $8a
    .byte $8a
    .byte $8a
    .byte $8a
    .byte $88
    .byte $86
    .byte $84
    .byte $82
    .byte $FF
SAMPLE_DHA_CXVX = * - SAMPLE_CXVX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $6b,  $6f,  $6f,  $6f,  $6f,  $6f,  $6f,  $c4
    .byte $6f,  $6f,  $6d,  $65,  $6f,  $6f,  $6e,  $c1
    .byte $6c,  $6f,  $6c,  $61,  $68,  $6d,  $6c,  $66
    .byte $63,  $69,  $69,  $64,  $62,  $68,  $68,  $64
    .byte $60,  $64,  $65,  $62,  $62,  $65,  $65,  $62
    .byte $61,  $63,  $62,  $ff
SAMPLE_DHIN_CXVX = * - SAMPLE_CXVX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $6f,  $6f,  $6f,  $6f,  $cf,  $6f,  $6f,  $6f
    .byte $6f,  $6f,  $cf,  $6b,  $69,  $cf,  $c6,  $c8
    .byte $cd,  $c3,  $c7,  $ca,  $c2,  $c6,  $c7,  $61
    .byte $c5,  $c5,  $61,  $c4,  $c4,  $61,  $c3,  $c3
    .byte $61,  $c2,  $c2,  $61,  $c1,  $c2,  $61,  $61
    .byte $c2,  $61,  $61,  $61,  $61,  $61,  $61,  $61
    .byte $61,  $61,  $61,  $ff
SAMPLE_NA_CXVX = * - SAMPLE_CXVX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $cf,  $cf,  $6b,  $cf,  $cf,  $65,  $cf,  $cf
    .byte $c5,  $cf,  $cf,  $c9,  $cf,  $ca,  $c8,  $cf
    .byte $c7,  $c8,  $cd,  $c4,  $c6,  $c9,  $c3,  $c5
    .byte $c7,  $64,  $64,  $c5,  $64,  $63,  $c4,  $63
    .byte $61,  $ff
SAMPLE_TI_CXVX = * - SAMPLE_CXVX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $cf,  $cf,  $63,  $6a,  $6c, $6a,  $66,  $60
    .byte $63,  $65,  $61,  $ff
SAMPLE_TUN_CXVX = * - SAMPLE_CXVX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $7f,  $1f,  $cf,  $cf,  $cf,  $cf,  $cf,  $cf
    .byte $cf,  $cf,  $ff,  $cf,  $cf,  $cf,  $cf,  $7d
    .byte $cd,  $cd,  $cd,  $c6,  $76,  $c6,  $c6,  $c6
    .byte $c6,  $c6,  $c6,  $ff
SAMPLE_TE_CXVX = * - SAMPLE_CXVX_TABLE
    ; converted with sound2TIA
    ; https://sampleswap.org/filebrowser-new.php?d=DRUMS%20(FULL%20KITS)/ETHNIC%20and%20WORLD%20PERCUSSION/
    .byte $cf,  $1f,  $ff


; first ADSR_ATTACK_TICKS entries are the attack, the next ADSR_DECAY_TICKS the
; decay down to 0 (keep in sync with tiamat.h)
ADSR_ATTACK_TICKS = 4
BASIC_ADSR:
    .byte 5,10,15,15,15,12,12,12,8,7,6,5,4,3,2,1,0,0,0,0,0,0
ADSR_LAST = * - BASIC_ADSR - 1

; period change for one semitone up, for pitch bend (see encode_deltas in
; scripts/tiamat_compile_pitch_table.py)
_SCALE_DELTALO_TIUNA:
SCALE_DELTALO_TIUNA = _SCALE_DELTALO_TIUNA - 1
    .byte 188 ; C_1 (0)
    .byte 163 ; C#1 (1)
    .byte 140 ; D_1 (2)
    .byte 118 ; D#1 (3)
    .byte 97 ; E_1 (4)
    .byte 77 ; F_1 (5)
    .byte 58 ; F#1 (6)
    .byte 40 ; G_1 (7)
    .byte 24 ; G#1 (8)
    .byte 8 ; A_1 (9)
    .byte 249 ; A#1 (10)
    .byte 235 ; B_1 (11)
    .byte 222 ; C_2 (12)
    .byte 209 ; C#2 (13)
    .byte 198 ; D_2 (14)
    .byte 187 ; D#2 (15)
    .byte 176 ; E_2 (16)
    .byte 166 ; F_2 (17)
    .byte 157 ; F#2 (18)
    .byte 148 ; G_2 (19)
    .byte 140 ; G#2 (20)
    .byte 132 ; A_2 (21)
    .byte 124 ; A#2 (22)
    .byte 117 ; B_2 (23)
    .byte 111 ; C_3 (24)
    .byte 104 ; C#3 (25)
    .byte 99 ; D_3 (26)
    .byte 93 ; D#3 (27)
    .byte 200 ; E_3 (28)
    .byte 174 ; F_3 (29)
    .byte 150 ; F#3 (30)
    .byte 127 ; G_3 (31)
    .byte 106 ; G#3 (32)
    .byte 85 ; A_3 (33)
    .byte 66 ; A#3 (34)
    .byte 48 ; B_3 (35)
    .byte 31 ; C_4 (36)
    .byte 15 ; C#4 (37)
    .byte 0 ; D_4 (38)
    .byte 241 ; D#4 (39)
    .byte 228 ; E_4 (40)
    .byte 215 ; F_4 (41)
    .byte 203 ; F#4 (42)
    .byte 191 ; G_4 (43)
    .byte 180 ; G#4 (44)
    .byte 170 ; A_4 (45)
    .byte 161 ; A#4 (46)
    .byte 200 ; B_4 (47)
    .byte 175 ; C_5 (48)
    .byte 150 ; C#5 (49)
    .byte 128 ; D_5 (50)
    .byte 106 ; D#5 (51)
    .byte 86 ; E_5 (52)
    .byte 66 ; F_5 (53)
    .byte 48 ; F#5 (54)
    .byte 31 ; G_5 (55)
    .byte 15 ; G#5 (56)
    .byte 0 ; A_5 (57)
    .byte 241 ; A#5 (58)
    .byte 228 ; B_5 (59)
    .byte 215 ; C_6 (60)
    .byte 203 ; C#6 (61)
    .byte 191 ; D_6 (62)
    .byte 181 ; D#6 (63)
    .byte 171 ; E_6 (64)
    .byte 161 ; F_6 (65)
    .byte 152 ; F#6 (66)
    .byte 143 ; G_6 (67)
    .byte 135 ; G#6 (68)
    .byte 128 ; A_6 (69)
    .byte 120 ; A#6 (70)
    .byte 114 ; B_6 (71)
    .byte 107 ; C_7 (72)
    .byte 101 ; C#7 (73)
    .byte 95 ; D_7 (74)
    .byte 90 ; D#7 (75)
    .byte 85 ; E_7 (76)
    .byte 80 ; F_7 (77)
    .byte 76 ; F#7 (78)
    .byte 71 ; G_7 (79)
    .byte 67 ; G#7 (80)
    .byte 64 ; A_7 (81)
    .byte 60 ; A#7 (82)
    .byte 57 ; B_7 (83)

_SCALE_DELTAHI_TIUNA:
SCALE_DELTAHI_TIUNA = _SCALE_DELTAHI_TIUNA - 1
    .byte 1 ; C_1 (0)
    .byte 1 ; C#1 (1)
    .byte 1 ; D_1 (2)
    .byte 1 ; D#1 (3)
    .byte 1 ; E_1 (4)
    .byte 1 ; F_1 (5)
    .byte 1 ; F#1 (6)
    .byte 1 ; G_1 (7)
    .byte 1 ; G#1 (8)
    .byte 1 ; A_1 (9)
    .byte 0 ; A#1 (10)
    .byte 0 ; B_1 (11)
    .byte 0 ; C_2 (12)
    .byte 0 ; C#2 (13)
    .byte 0 ; D_2 (14)
    .byte 0 ; D#2 (15)
    .byte 0 ; E_2 (16)
    .byte 0 ; F_2 (17)
    .byte 0 ; F#2 (18)
    .byte 0 ; G_2 (19)
    .byte 0 ; G#2 (20)
    .byte 0 ; A_2 (21)
    .byte 0 ; A#2 (22)
    .byte 0 ; B_2 (23)
    .byte 0 ; C_3 (24)
    .byte 0 ; C#3 (25)
    .byte 0 ; D_3 (26)
    .byte 0 ; D#3 (27)
    .byte 1 ; E_3 (28)
    .byte 1 ; F_3 (29)
    .byte 1 ; F#3 (30)
    .byte 1 ; G_3 (31)
    .byte 1 ; G#3 (32)
    .byte 1 ; A_3 (33)
    .byte 1 ; A#3 (34)
    .byte 1 ; B_3 (35)
    .byte 1 ; C_4 (36)
    .byte 1 ; C#4 (37)
    .byte 1 ; D_4 (38)
    .byte 0 ; D#4 (39)
    .byte 0 ; E_4 (40)
    .byte 0 ; F_4 (41)
    .byte 0 ; F#4 (42)
    .byte 0 ; G_4 (43)
    .byte 0 ; G#4 (44)
    .byte 0 ; A_4 (45)
    .byte 0 ; A#4 (46)
    .byte 1 ; B_4 (47)
    .byte 1 ; C_5 (48)
    .byte 1 ; C#5 (49)
    .byte 1 ; D_5 (50)
    .byte 1 ; D#5 (51)
    .byte 1 ; E_5 (52)
    .byte 1 ; F_5 (53)
    .byte 1 ; F#5 (54)
    .byte 1 ; G_5 (55)
    .byte 1 ; G#5 (56)
    .byte 1 ; A_5 (57)
    .byte 0 ; A#5 (58)
    .byte 0 ; B_5 (59)
    .byte 0 ; C_6 (60)
    .byte 0 ; C#6 (61)
    .byte 0 ; D_6 (62)
    .byte 0 ; D#6 (63)
    .byte 0 ; E_6 (64)
    .byte 0 ; F_6 (65)
    .byte 0 ; F#6 (66)
    .byte 0 ; G_6 (67)
    .byte 0 ; G#6 (68)
    .byte 0 ; A_6 (69)
    .byte 0 ; A#6 (70)
    .byte 0 ; B_6 (71)
    .byte 0 ; C_7 (72)
    .byte 0 ; C#7 (73)
    .byte 0 ; D_7 (74)
    .byte 0 ; D#7 (75)
    .byte 0 ; E_7 (76)
    .byte 0 ; F_7 (77)
    .byte 0 ; F#7 (78)
    .byte 0 ; G_7 (79)
    .byte 0 ; G#7 (80)
    .byte 0 ; A_7 (81)
    .byte 0 ; A#7 (82)
    .byte 0 ; B_7 (83)

; AUDV for (level << 4) | channel volume
VOLUME_TABLE:
    .repeat 16, LEVEL
    .repeat 16, VOL
    .byte (LEVEL * (VOL + 1)) >> 4
    .endrepeat
    .endrepeat
