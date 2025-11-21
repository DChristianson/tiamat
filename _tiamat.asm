



;[e5 [b4 c5] d5 [c5 b4]]
;[a4 [a4 c5] e5 [d5 c5]]
N___ = 0
N_E5 = 1
N_D5 = 2
N_C5 = 3
N_B4 = 4
N_A4 = 5
SUBCYCLE = $80
SPEED = $90
SWITCH = $c0
END = $ff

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


CYCLE_SPEEDS_LO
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
CYCLE_SPEEDS_HI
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



SAMPLE_START
        byte SWITCH, SAMPLE_END, 0
        byte SUBCYCLE, P_0_END
        byte N_E5
        byte SUBCYCLE, P_1_END
        byte N_B4, N_C5 
P_1_END = . - SAMPLE_START
        byte SPEED + 4
        byte N_D5
        byte SUBCYCLE, P_2_END
        byte N_C5, N_B4
P_2_END = . - SAMPLE_START
        byte SPEED + 4
P_0_END = . - SAMPLE_START
        byte SPEED + 3
        byte SUBCYCLE, P_3_END
        byte N_A4
        byte SUBCYCLE, P_4_END
        byte N_A4, N_C5 
P_4_END = . - SAMPLE_START
        byte SPEED + 4
        byte N_E5
        byte SUBCYCLE, P_5_END
        byte N_D5, N_C5
P_5_END = . - SAMPLE_START
        byte SPEED + 4
P_3_END = . - SAMPLE_START
        byte SPEED + 3

        byte SUBCYCLE, P_6_END
        byte N_B4
        byte SUBCYCLE, P_7_END
        byte N___, N_C5 
P_7_END = . - SAMPLE_START
        byte SPEED + 4
        byte N_D5, N_E5
P_6_END = . - SAMPLE_START
        byte SPEED + 3
        byte SUBCYCLE, P_8_END
        byte N_C5, N_A4, N_A4, N___
P_8_END = . - SAMPLE_START
        byte SPEED + 3
        byte END

SAMPLE_END = . - SAMPLE_START

SCALE_AUDCX
    byte 0
    byte 4
    byte 4
    byte 4
    byte 4
    byte 12
SCALE_AUDFX
    byte 0
    byte 22
    byte 25
    byte 28
    byte 31
    byte 11
SCALE_AUDVX
    byte 0
    byte 15
    byte 15
    byte 15
    byte 15
    byte 15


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
    ; stacks
    lda #$7F
    sta channel_stack_0
    lda #$00
    sta channel_stack_1
    ; tempo
    ;lda #0 already 0
    sta channel_cycle_speed_0
    sta channel_cycle_speed_1
    sta channel_timer_0_lo
    sta channel_timer_1_lo
    sta channel_timer_0_hi
    sta channel_timer_1_hi
    rts


._tm_subcycle_end
    ldx #$7F
    txs
    bne ._tm_play_next 
tiamat_play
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
    sty tmp_channel_ptr
    ldx channel_stack,y
    beq ._tm_play_skip
    txs
._tm_play_next
    pla
    bmi ._tm_subcycle
._tm_play_note
    ; a is note to play
    ldy tmp_channel_ptr
    tax
    lda SCALE_AUDCX,x
    sta AUDC0,y
    lda SCALE_AUDFX,x
    sta AUDF0,y
    lda SCALE_AUDVX,x
    sta AUDV0,y
    ; save stack
    tsx
    stx channel_stack,y
    ; update timer
    ldx channel_cycle_speed,y
    lda channel_timer_0_lo,y
    clc
    adc CYCLE_SPEEDS_LO,x
    sta channel_timer_0_lo,y
    lda channel_timer_0_hi,y
    adc CYCLE_SPEEDS_HI,x
    sta channel_timer_0_hi,y
._tm_play_skip
    dey
    bpl ._tm_play
    jmp tiamat_play_return

._tm_subcycle
    cmp #END
    beq ._tm_subcycle_end
    cmp #SUBCYCLE
    beq ._tm_subcycle_notes
    cmp #SWITCH
    bne ._tm_subcycle_speed
    pla
    pla
    jmp ._tm_play_next
._tm_subcycle_notes
    pla
    tax
    lda heap,x  
    and #$0f
    clc
    adc channel_cycle_speed,y
    sta channel_cycle_speed,y
    jmp ._tm_play_next
._tm_subcycle_speed
    and #$0f
    eor #$ff
    clc
    adc #1
    clc
    adc channel_cycle_speed,y
    sta channel_cycle_speed,y
    jmp ._tm_play_next

    ; [+ptr
;     tax
;     ldy $00,x
;     ; shift tempo down
;     ldx channel_idx
; ._tm_subcycle_down_loop  
;     lsr channel_cycle_1,x
;     rol channel_cycle_0,x
;     dey
;     bpl ._tm_subcycle_down_loop    
;     bmi tiamat_play
; ._tm_subcycle_switch
;     ; advance to next alternate subcycle
;     inx
;     lda audio_buffer,x
;     pha
;     inx
;     cmp audio_buffer,x
;     bne ._tm_advance_alternate
;     txa 
;     tay
;     iny
;     byte $2c
; ._tm_advance_alternate
;     ldy audio_buffer,x
; ._tm_eval_alternate
;     lda audio_buffer,y
;     bpl ._tm_store_alternate
;     sta temp_data 
;     iny 
;     lda audio_buffer,y
;     sta audio_buffer,x
;     lda temp_data
;     jmp ._tm_subcycle
; ._tm_store_alternate
;     iny 
;     sty audio_buffer,x
;     jmp ._tm_play_note
; ._tm_subcycle_notes
;     ; shift down timer
;     lda subcycle_exit
;     pha
;     inx
;     lda audio_buffer,x
;     sta subcycle_exit

;     tax    
;     ldy audio_buffer,x
;     ; TODO DIV Y

    
;     lda 
;     bpl .next
