



SUBCYCLE  = $80
CHOOSE    = $c0
MULTIPLY  = $e0
OPERAND_MASK = $e0
VALUE_MASK = $1f

CHANNEL_STACK_DEPTH = 8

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


advance_example
    lda example
    clc
    adc #1
    and #$03
    sta example
init_demo
    ; 
    jsr load_example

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

advance_tuning
    lda channel_tuning,x
    clc
    adc #1
    and #$03
    sta channel_tuning,x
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
    cmp #MULTIPLY
    beq ._tm_subcycle_multiply
._tm_subcycle_choose
    ; TODO: implement choice operator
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
    and #VALUE_MASK
    dex
    sta channel_stack,x
    stx channel_stack_frame,y
    jmp ._tm_play_stack_check

._tm_subcycle_multiply
    ; TODO: implement completion
    pla
    ; save playback index
    tsx
    stx channel_playback_index,y
    ; save current context
    ldx channel_stack_frame,y
    lda channel_cycle_speed,y
    dex  
    sta channel_stack,x
    dex
    lda #1
    sta channel_stack,x
    stx channel_stack_frame,y
    lda tmp_operator
    and #VALUE_MASK
    bpl ._tm_speed_multiply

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
    and #VALUE_MASK
    dex
    sta channel_stack,x
    stx channel_stack_frame,y
._tm_speed_multiply
    ; calculate new speed
    lsr
    tax
    lda channel_cycle_speed,y
.._tm_speed_multiply_loop
    ; TODO: handle non power of two
    asl
    dex
    bne .._tm_speed_multiply_loop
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
    ; force ring tuning to round up based on fraction
    lda #128
    sta audqx,x
ring_tuning
    lda channel_note,x
    beq ._tm_play_rest
    tay
    lda SCALE_AUDCX_TIUNA,y
    sta audcx,x
    lda audqx,x
    clc
    adc SCALE_FRAQ_TIUNA,y
    sta audqx,x
    lda #0    
._tm_update_freq
    adc SCALE_AUDFX_TIUNA,y
._tm_save_freq
    sta audfx,x
    ; BUGBUG: TODO: volume wf?
    lda #15
._tm_play_rest
    sta audvx,x
    jmp ._tm_update_note_return

TUNING_FN_LO
    byte <(standard_tuning - 1)
    byte <(ring_tuning - 1)
    byte <(ring_tuning - 1)
    byte <(ring_tuning - 1)
TUNING_FN_HI
    byte >(standard_tuning - 1)
    byte >(ring_tuning - 1)
    byte >(ring_tuning - 1)
    byte >(ring_tuning - 1)


;                 ; 35
; end_line_0_     ; 41
;     inc cnt0    ; 46
; cmp0 = *+1-end_line_0_+end_line_0
;     lda #0      ; 48
; cnt0 = *+1-end_line_0_+end_line_0
;     cmp #0      ; 50
;     lda #0      ; 52
;     bcs ++      ; 54
;     sta cnt0    ; 57
; freq0 = *+1-end_line_0_+end_line_0
;     ldx #0      ; 59
; acc0 = *+1-end_line_0_+end_line_0
;     lda #0      ; 61
; frac0 = *+1-end_line_0_+end_line_0
;     adc #0      ; 63
;     sta acc0    ; 66
;     bcc +       ; 68
;     inx         ; 70
; +   stx cmp0    ; 73
;     sta WSYNC   ; 76
;     stx AUDF0   ; 3
;     rts         ; 9
; +               ; =35-9=26
; -   sta WSYNC
;     rts

; end_line_1_
;     inc cnt1
; cmp1 = *+1-end_line_0_+end_line_0
;     lda #0
; cnt1 = *+1-end_line_0_+end_line_0
;     cmp #0
;     lda #0
;     bcs -
;     sta cnt1
; freq1 = *+1-end_line_0_+end_line_0
;     ldx #0
; acc1 = *+1-end_line_0_+end_line_0
;     lda #0
; frac1 = *+1-end_line_0_+end_line_0
;     adc #0
;     sta acc1
;     bcc +
;     inx
; +   stx cmp1
;     sta WSYNC
;     stx AUDF1
;     rts
; end_line_end