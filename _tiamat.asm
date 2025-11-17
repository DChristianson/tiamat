



;[e5 [b4 c5] d5 [c5 b4]]
;[a4 [a4 c5] e5 [d5 c5]]
BASE_CYCLE = $1000
N_E5 = 0
N_D5 = 1
N_C5 = 2
N_B4 = 3
N_A4 = 4
SUBCYCLE = $80
SPEED = $90
SWITCH = $c0
END = $ff



SAMPLE_START
        byte SWITCH, SAMPLE_END, 0
        byte SUBCYCLE, $80 + P_0_END
        byte N_E5
        byte SUBCYCLE,$80 + P_1_END
        byte N_B4, N_C5 
P_1_END = . - SAMPLE_START
        byte SPEED + 2
        byte N_D5
        byte SUBCYCLE, $80 + P_2_END
        byte N_C5, N_B4
P_2_END = . - SAMPLE_START
        byte SPEED + 2
P_0_END = . - SAMPLE_START
        byte SPEED + 4
        byte SUBCYCLE, $80 + P_3_END
        byte N_A4
        byte SUBCYCLE, $80 + P_4_END
        byte N_A4, N_C5 
P_4_END = . - SAMPLE_START
        byte SPEED + 2
        byte N_E5
        byte SUBCYCLE, $80 + P_5_END
        byte N_D5, N_C5
P_5_END = . - SAMPLE_START
        byte SPEED + 2
P_3_END = . - SAMPLE_START
        byte SPEED + 4
        byte END
SAMPLE_END = . - SAMPLE_START

SCALE_AUDCX
    byte 4
    byte 4
    byte 4
    byte 4
    byte 12
SCALE_AUDFX
    byte 22
    byte 25
    byte 28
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
    lda #>BASE_CYCLE
    sta channel_cycle_0_hi
    sta channel_cycle_1_hi
    lda #<BASE_CYCLE
    sta channel_cycle_0_lo
    sta channel_cycle_1_lo
    ; stacks
    lda #$7F
    sta channel_stack_0
    lda #$00
    sta channel_stack_1
    rts


._tm_subcycle_end
    ldx #$7F
    txs
    bne ._tm_play_next 
tiamat_play
    ldy #1
._tm_play
    ; decrement timer
    lda channel_timer_0_hi,y
    sec
    sbc #1
    sta channel_timer_0_hi,y
    bpl ._tm_play_skip
    ; process next note
    sty channel_ptr
    ldx channel_stack,y
    beq ._tm_play_skip
    txs
._tm_play_next
    pla
    bmi ._tm_subcycle
._tm_play_note
    ; a is note to play
    ldy channel_ptr
    tax
    lda SCALE_AUDCX,x
    sta AUDC0,y
    lda SCALE_AUDFX,x
    sta AUDF0,y
    lda #15
    sta AUDV0,x
    ; save stack
    tsx
    stx channel_stack,y
    ; update timer
    lda channel_timer_0_lo,y
    clc
    adc channel_cycle_0_lo,y
    sta channel_timer_0_lo,y
    lda channel_timer_0_hi,y
    adc channel_cycle_0_hi,y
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
._tm_subcycle_notes
    pla
._tm_subcycle_speed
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
