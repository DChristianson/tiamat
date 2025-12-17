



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
        ; load and compile
        jsr load_example
        jsr compile_program
        ; playback indices
        ldy #0
        lda #$FF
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
        lda #-1 ; suppress channel 1 for now
        sta channel_stack_frame_1
        sta channel_display_index_1

        ; tempo
        lda #0 
        sta channel_timer_0_lo
        sta channel_timer_1_lo
        sta channel_timer_0_hi
        sta channel_timer_1_hi

        rts

compile_program
        lda #0
        sta tmp_compile_counter
        tax
        tay
._compile_next_token
        lda display_read,y
        beq ._compile_rest
        cmp #OPERATIONS_INDEX
        bmi ._compile_note
        ; operation
        iny
        sty tmp_operator_index
        sec
        sbc #OPERATIONS_INDEX
        tay
        lda OPERATOR_TABLE_LO,y
        sta tmp_operator_jump_lo
        lda OPERATOR_TABLE_HI,y
        sta tmp_operator_jump_hi
        jmp (tmp_operator_jump)
compile_operator_return
        inc tmp_compile_counter
compile_operator_return_noinc
        ldy tmp_operator_index
        jmp ._compile_next_token

; ._compile_note
;         clc
;         adc #NOTE_B_2
;         cmp #NOTE_KICK
;         bmi ._compile_rest
;         sec
;         sbc #11
; ._compile_rest
;        sta heap,x
._compile_note
._compile_rest
        sty heap,x ; storing ref to note instead of actual note
        inx 
        ; TODO: check end
        iny
        sty tmp_operator_index
        inc tmp_compile_counter
        jmp ._compile_next_token
op_channel
op_cursor
op_blank
._compile_end
        rts       

op_subcycle_start
        lda tmp_compile_counter
        pha
        lda #SUBCYCLE
        sta heap,x
        txa
        pha
        inx 
        lda #0
        sta tmp_compile_counter
        jmp compile_operator_return_noinc

op_choose_start
        lda tmp_compile_counter
        pha
        lda #CHOOSE
        sta heap,x
        txa
        pha
        inx 
        ; extra space for counter var
        inx 
        lda #0
        sta tmp_compile_counter
        jmp compile_operator_return_noinc

op_subcycle_end
op_choose_end
        pla 
        tay
        lda tmp_compile_counter
        clc
        adc heap,y
        sta heap,y
        pla
        sta tmp_compile_counter
        jmp compile_operator_return

op_mult_2
op_mult_3
op_mult_4
        tya
        sec
        sbc #2
        clc ; bugbug: NEED?
        adc #MULTIPLY
        sta heap,x
        jmp compile_operator_return_noinc


OPERATOR_TABLE_LO
    byte #<op_subcycle_start
    byte #<op_subcycle_end
    byte #<op_choose_start
    byte #<op_choose_end
    byte #<op_mult_2
    byte #<op_mult_3
    byte #<op_mult_4
    byte #<op_channel
    byte #<op_cursor
    byte #<op_blank
    
OPERATOR_TABLE_HI
    byte #>op_subcycle_start
    byte #>op_subcycle_end
    byte #>op_choose_start
    byte #>op_choose_end
    byte #>op_mult_2
    byte #>op_mult_3
    byte #>op_mult_4
    byte #>op_channel
    byte #>op_cursor
    byte #>op_blank


advance_tuning
    lda channel_tuning,x
    clc
    adc #1
    and #$03
    sta channel_tuning,x
    rts

._tm_subcycle_end
    ; TODO: init channel
    lda #$FF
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
._tm_play_next
    inx
    lda heap_read,x
    bmi ._tm_subcycle
._tm_play_note
    ; save playback index
    stx channel_playback_index,y
    ; a is location of note to play
    tax
    stx channel_display_index,y
    lda display_read,x
    beq ._tm_play_update_note
    clc
    adc #NOTE_B_2
    cmp #NOTE_Cs7
    bmi ._tm_play_update_note
    clc
    adc #11
._tm_play_update_note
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
    inx
    lda heap_read,x
    ; save playback index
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
    inx
    lda heap_read,x
    ; save playback index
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
