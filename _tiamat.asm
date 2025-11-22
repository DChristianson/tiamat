



;[e5 [b4 c5] d5 [c5 b4]]
;[a4 [a4 c5] e5 [d5 c5]]
N___ = 0
N_A5 = 1
N_G5 = 2
N_F5 = 3
N_E5 = 4
N_D5 = 5
N_C5 = 6
N_B4 = 7
N_A4 = 8
SUBCYCLE = $80
SWITCH = $c0
OPERAND_MASK = $c0
VALUE_MASK = $0f

CHANNEL_STACK_HEIGHT = 8

CYCLE_SPEED_01 = $1000
CYCLE_SPEED_02 = $0800
CYCLE_SPEED_03 = $0555
CYCLE_SPEED_04 = $0400
CYCLE_SPEED_05 = $0333
CYCLE_SPEED_06 = $02aa
CYCLE_SPEED_07 = $0249
CYCLE_SPEED_08 = $0200
CYCLE_SPEED_09 = $01c7
CYCLE_SPEED_0A = $0199
CYCLE_SPEED_0B = $0174
CYCLE_SPEED_0C = $0155
CYCLE_SPEED_0D = $013b
CYCLE_SPEED_0E = $0124
CYCLE_SPEED_0F = $0111
CYCLE_SPEED_10 = $0100


CHANNEL_STACK_TOP
    byte CHANNEL_0_STACK_TOP
    byte CHANNEL_1_STACK_TOP

CYCLE_SPEEDS_LO = . - 1
    byte <CYCLE_SPEED_01
    byte <CYCLE_SPEED_02
    byte <CYCLE_SPEED_03
    byte <CYCLE_SPEED_04
    byte <CYCLE_SPEED_05
    byte <CYCLE_SPEED_06
    byte <CYCLE_SPEED_07
    byte <CYCLE_SPEED_08
    byte <CYCLE_SPEED_09
    byte <CYCLE_SPEED_0A
    byte <CYCLE_SPEED_0B
    byte <CYCLE_SPEED_0C
    byte <CYCLE_SPEED_0D
    byte <CYCLE_SPEED_0E
    byte <CYCLE_SPEED_0F
CYCLE_SPEEDS_HI = . - 1
    byte >CYCLE_SPEED_01
    byte >CYCLE_SPEED_02
    byte >CYCLE_SPEED_03
    byte >CYCLE_SPEED_04
    byte >CYCLE_SPEED_05
    byte >CYCLE_SPEED_06
    byte <CYCLE_SPEED_07
    byte >CYCLE_SPEED_08
    byte >CYCLE_SPEED_09
    byte >CYCLE_SPEED_0A
    byte >CYCLE_SPEED_0B
    byte >CYCLE_SPEED_0C
    byte >CYCLE_SPEED_0D
    byte >CYCLE_SPEED_0E
    byte >CYCLE_SPEED_0F


; Korobeiniki
SAMPLE_START
        byte SWITCH + 8, 0

        byte SUBCYCLE + 4
        byte N_E5
        byte SUBCYCLE + 2
        byte N_B4, N_C5 
        byte N_D5
        byte SUBCYCLE + 2
        byte N_C5, N_B4

        byte SUBCYCLE + 4
        byte N_A4
        byte SUBCYCLE + 2
        byte N_A4, N_C5 
        byte N_E5
        byte SUBCYCLE + 2
        byte N_D5, N_C5

        byte SUBCYCLE + 4
        byte N_B4
        byte SUBCYCLE + 2
        byte N___, N_C5 
        byte N_D5, N_E5

        byte SUBCYCLE + 4
        byte N_C5, N_A4, N_A4, N___

        byte SUBCYCLE + 4
        byte SUBCYCLE + 2
        byte N___, N_D5
        byte SUBCYCLE + 2
        byte N___, N_F5 
        byte N_A5
        byte SUBCYCLE + 2
        byte N_G5, N_F5

        byte SUBCYCLE + 4
        byte N_E5
        byte SUBCYCLE + 2
        byte N___, N_C5 
        byte N_E5
        byte SUBCYCLE + 2
        byte N_D5, N_C5

        byte SUBCYCLE + 4
        byte N_B4
        byte SUBCYCLE + 2
        byte N_B4, N_C5 
        byte N_D5, N_E5

        byte SUBCYCLE + 4
        byte N_C5, N_A4
        byte N_A4, N___

SAMPLE_END = . - SAMPLE_START

SCALE_AUDCX
    byte 0
    byte 4
    byte 4
    byte 4
    byte 4
    byte 4
    byte 4
    byte 4
    byte 12
SCALE_AUDFX
    byte 0
    byte 17
    byte 19
    byte 21
    byte 22
    byte 25
    byte 28
    byte 30
    byte 11
SCALE_AUDVX
    byte 0
    byte 15
    byte 15
    byte 15
    byte 15
    byte 15
    byte 15
    byte 15
    byte 15
SCALE_AUDFX_ALT
    byte 0
    byte 17
    byte 19
    byte 21
    byte 23
    byte 26
    byte 29
    byte 31
    byte 11


; N_E+5 22, 12
; N_E-5 23, 12
; N_D+5 25, 12
; N_D-5 26, 12
; N_C+5 28, 12
; N_C-5 29, 12
; N_B+4 1,   4
; N_B-4 31, 12
; N_A4  11,  4


; pla  pla  pla 
; note note note

; pla  pla 
; note [               ]


init_demo
    ldx #SAMPLE_END-1
._copy_pattern_loop
    lda SAMPLE_START,x
    sta heap,x
    dex
    bpl ._copy_pattern_loop
    ; playback indices
    ldy #0
    lda #$7F
    sta channel_playback_index,y
    ldx CHANNEL_STACK_TOP,y
    dex
    lda #1
    sta channel_stack,x
    dex
    sta channel_stack,x
    sta channel_cycle_speed_0
    sta channel_cycle_speed_1
    stx channel_stack_frame,y
    lda #-1
    sta channel_stack_frame_1

    ; tempo
    lda #0 
    sta channel_timer_0_lo
    sta channel_timer_1_lo
    sta channel_timer_0_hi
    sta channel_timer_1_hi
    rts


._tm_subcycle_end
    ; TODO: init channel
    lda #$7F
    sta channel_playback_index_0
    ldy #0
    ldx CHANNEL_STACK_TOP,y
    dex
    lda #1
    sta channel_stack,x
    dex
    sta channel_stack,x
    stx channel_stack_frame,y
    bne ._tm_play_stack_check 
tiamat_play
    tsx
    stx tmp_save_stack
    ldy #1
._tm_play
    ; decrement timer
    lda channel_timer_lo,y
    sec
    sbc #$20
    sta channel_timer_lo,y
    lda channel_timer_hi,y
    sbc #0
    sta channel_timer_hi,y
    bpl ._tm_play_skip
    ; process next note
._tm_play_stack_check_next
    ldx channel_stack_frame,y
    bmi ._tm_play_skip
._tm_play_stack_check
    dec channel_stack,x
    bpl ._tm_play_advance_note
._tm_play_stack_pop
    inx
    lda channel_stack,x
    sta channel_cycle_speed,y
    inx
    txa
    cmp CHANNEL_STACK_TOP,y
    bne ._tm_play_stack_check
    beq ._tm_subcycle_end
._tm_play_advance_note
    stx channel_stack_frame,y
    ldx channel_playback_index,y
    txs
._tm_play_next
    pla
    bmi ._tm_subcycle
._tm_play_note
    ; save playback index
    tsx
    stx channel_playback_index,y
    ; a is note to play
    sta channel_note,y
    ; update note timer
    ldx channel_cycle_speed,y
    lda CYCLE_SPEEDS_LO,x
    sta channel_timer_0_lo,y
    lda CYCLE_SPEEDS_HI,x
    sta channel_timer_0_hi,y
._tm_play_skip
    dey
    bpl ._tm_play
    ldx tmp_save_stack
    txs
    jmp tiamat_play_return


._tm_subcycle
    ; TEST is subcycle or switch
    sta tmp_operator
    and #OPERAND_MASK
    cmp #SUBCYCLE
    beq ._tm_subcycle_notes
    ; assume switch

._tm_subcycle_switch
    ; TODO: implement switch angle operator
    pla
    ; save playback index
    tsx
    stx channel_playback_index,y
    ; save current context
    ldx channel_stack_frame,y
    lda channel_cycle_speed,y
    dex  
    sta channel_stack,x
    lda tmp_operator
    and #$03f
    dex
    sta channel_stack,x
    stx channel_stack_frame,y
    jmp ._tm_play_stack_check

._tm_subcycle_notes
    ; save playback index
    tsx
    stx channel_playback_index,y
    ; save current context
    ldx channel_stack_frame,y
    lda channel_cycle_speed,y
    dex  
    sta channel_stack,x
    lda tmp_operator
    and #$03f
    dex
    sta channel_stack,x
    stx channel_stack_frame,y
    ; calculate new speed
    lsr
    tax
    lda channel_cycle_speed,y
._tm_speed_multiply
    ; TODO: handle non power of two
    asl
    dex
    bne ._tm_speed_multiply
    sta channel_cycle_speed,y
    jmp ._tm_play_stack_check_next

tiamat_update
    ldx #1
._tm_update_note
    ldy channel_tuning,x
    lda TUNING_FN_HI,y
    pha
    lda TUNING_FN_LO,y
    pha
    rts
._tm_update_note_return
    dex
    bpl ._tm_update_note
    rts

standard_tuning
    lda channel_note,x
    beq ._tm_play_rest
    tay
    lda SCALE_AUDCX,y
    sta AUDC0,x
    jmp ._tm_update_freq

ring_tuning
    lda channel_note,x
    beq ._tm_play_rest
    tay
    lda SCALE_AUDCX,y
    sta AUDC0,x
    lda frame
    lsr
    bcc ._tm_update_freq
    lda SCALE_AUDFX_ALT,y
    bcs ._tm_save_freq
._tm_update_freq
    lda SCALE_AUDFX,y
._tm_save_freq
    sta AUDF0,x
    lda channel_timer_lo,x
    sec
    sbc #$20
    lda channel_timer_hi,x
    sbc #0
    bmi ._tm_play_rest
    lda SCALE_AUDVX,y
._tm_play_rest
    sta AUDV0,x
    jmp ._tm_update_note_return

TUNING_FN_LO
    byte <(standard_tuning - 1)
    byte <(ring_tuning - 1)
TUNING_FN_HI
    byte >(standard_tuning - 1)
    byte >(ring_tuning - 1)
