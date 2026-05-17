



SKIP     = %10000000 ; 1000xxxx xxxxxxxx
GATE0    = %10010000 ; 1001xxxx xxxxxxxx
GATE1    = %10100000 ; 1010xxxx xxxxxxxx
BCNE     = %10110000 ; 1011xxxx xxxxxxxx
SUBCYCLE = %11000000 ; 11xxxxxx
OPERAND_MASK = $f0
VALUE_MASK = $0f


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
        and #$07
        sta example
init_demo
        ; load and compile
        jsr load_example
        jsr compile_program
        ; playback indices
        ldy #0
        lda #$ff
        sta channel_playback_index,y
        ldx CHANNEL_STACK_TOP,y
        dex
        lda #1 ; initial speed
        sta channel_stack,x
        dex
        lda #0 ; initial count
        sta channel_stack,x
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
        ; done
        rts

compile_program
        ldx #$ff
        stx compile_last_gate_index
        stx compile_event_counter
        inx ; should be -1
        stx compile_read_index
._compile_next_token
        ldy compile_read_index
        lda display_read,y
        inc compile_read_index
        cmp #OPERATIONS_INDEX
        bmi ._compile_note
        ; execute operation
        sec
        sbc #OPERATIONS_INDEX
        tay
        lda OPERATOR_TABLE_LO,y
        sta tmp_operator_jump_lo
        lda OPERATOR_TABLE_HI,y
        sta tmp_operator_jump_hi
        jmp (tmp_operator_jump)
compile_operator_return
compile_note_return
        ldy compile_last_gate_index
        bmi ._compile_increment_event_counter
        lda heap,y
        bne op_mult_end
._compile_increment_event_counter
        inc compile_event_counter
compile_operator_return_noinc
        jmp ._compile_next_token ; BUGBUG: need?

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
        jsr op_check_gate
        ; storing ref to note instead of actual note
        ldy compile_read_index
        dey
        sty heap,x
        inx 
        jmp compile_note_return
op_channel
op_cursor
op_blank
._compile_end
        lda #BCNE
        sta heap,x
        rts       

op_mult_2
op_mult_3
op_mult_4
        tya ; operation index
        pha
        jsr op_check_gate ; check if we are gate building
        pla
        sec
        sbc #(MULTIPLY_OFFSET + 1)
        clc
        adc #SUBCYCLE
        sta heap,x
        jmp ._op_save_pc_for_gate
op_subcycle_start
        jsr op_check_gate
        lda #SUBCYCLE
        sta heap,x
        ldy #$ff
        bmi ._op_push_compile_stack
op_choose_start
        jsr op_check_gate
        lda #GATE0
        sta heap,x
        inx ; increment 12 bit pointer 
        lda #0
        sta heap,x
._op_save_pc_for_gate
        txa ; move current PC to x
        tay
._op_push_compile_stack ; y is last gate index
        lda compile_event_counter
        pha
        lda compile_last_gate_index
        pha
        txa ; last compiled operator index
        pha
        sty compile_last_gate_index
        inx
        lda #$ff
        sta compile_event_counter
        jmp compile_operator_return_noinc

op_mult_end
        lda #BCNE
        sta heap,x
        inx
        pla ; last operation index, point back to start of subcycle
        sta heap,x
        inx
        bpl ._op_pop_compile_stack
op_choose_end
        ldy compile_last_gate_index
        dex
        stx heap,y ; store pointer to this gate at previous gate
        inx
        lda #SKIP ; add a skip backwards to end of gate sequence
        sta heap,x
        inx ; 12 bit pointer
        pla    ; last operation index, store in this gate
        sec    ; subtract two to get start of gate
        sbc #2 ;
        sta heap,x
        inx
        bpl ._op_pop_compile_stack
op_subcycle_end
        pla ; last operation index, add to last subcyle
        tay
        lda compile_event_counter
        clc
        adc heap,y
        sta heap,y
._op_pop_compile_stack
        pla 
        sta compile_last_gate_index
        pla
        sta compile_event_counter
        jmp compile_operator_return

op_check_gate
        ; check if we are building a gate list
        ldy compile_last_gate_index
        bmi ._op_check_gate_return
        txa ; get current write index
        clc; intentional, want carry
        sbc compile_last_gate_index
        beq ._op_check_gate_return
        dex        ;
        stx heap,y ; store pointer to next gate at previous gate
        inx        ;
        lda #SKIP
        sta heap,x
        inx ; 12 bit pointer
        lda #0
        sta heap,x
        stx compile_last_gate_index
        inx 
._op_check_gate_return
        rts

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
    ldx channel_playback_index,y
    inx
    bmi ._tm_subcycle_heap_overflow
    lda heap_read,x
    cmp #BCNE
    bne ._tm_subcycle_end_continue
._tm_subcycle_heap_overflow
    lda #$FF
    sta channel_playback_index,y
._tm_subcycle_end_continue
    ldx CHANNEL_STACK_TOP,y
    dex
    lda #1
    sta channel_stack,x
    dex
    lda #0
    sta channel_stack,x
    stx channel_stack_frame,y
    bne ._tm_play_stack_check 
tiamat_play
    ldy #1
._tm_play
    lda channel_stack_frame,y
    bmi ._tm_play_skip
    cmp CHANNEL_STACK_TOP,y
    beq ._tm_subcycle_end
    ; decrement timer
    lda channel_timer_lo,y
    sec
    sbc #$30
    sta channel_timer_lo,y
    lda channel_timer_hi,y
    sbc #0
    sta channel_timer_hi,y
    bpl ._tm_play_skip
    ; process next note
tm_operator_next_note
    ldx channel_playback_index,y
._tm_play_next
    inx
    lda heap_read,x
    ; save playback index
    stx channel_playback_index,y
    bmi ._tm_operator
._tm_play_note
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
    ldx channel_stack_frame,y
    lda channel_stack+1,x ; get current speed
    tax
    lda CYCLE_SPEEDS_LO,x
    sta channel_timer_lo,y
    lda CYCLE_SPEEDS_HI,x
    sta channel_timer_hi,y
    lda #0
    sta audqx,y
tm_operator_return
    ldx channel_stack_frame,y
._tm_play_stack_check
    dec channel_stack,x
    bpl ._tm_play_advance_note
._tm_play_stack_pop
    inx
    inx
    txa
    cmp CHANNEL_STACK_TOP,y
    bne ._tm_play_stack_check
._tm_play_advance_note
    stx channel_stack_frame,y
._tm_play_skip
    dey
    bpl ._tm_play
    jmp tiamat_play_return

._tm_operator
    sta tmp_operator
    lsr
    lsr
    lsr
    lsr
    and #$07
    tax
    lda TM_OPERATOR_TABLE_LO,x
    sta tmp_operator_jump_lo
    lda TM_OPERATOR_TABLE_HI,x
    sta tmp_operator_jump_hi
    jmp (tmp_operator_jump)

tm_op_bcne
    ; branch if not equal
    lda tmp_operator
    and #VALUE_MASK
    sta tmp_operator
    ldx channel_playback_index,y
    lda heap_read+1,x
    tax
    lda heap_read,x
    and #VALUE_MASK
    ldx channel_playback_index,y
    cmp tmp_operator
    beq ._tm_op_bcne_next
    inc heap_read,x
    inx
    lda heap_read,x
    sta channel_playback_index,y
    jmp tm_operator_next_note
._tm_op_bcne_next
    lda #BCNE
    sta heap_read,x
    inx
    stx channel_playback_index,y
    jmp tm_operator_return ; register this as a completed note

tm_op_gate0
    ldx channel_playback_index,y
    lda #SKIP
    sta heap_read,x ; convert current to skip
    inx
    lda heap_read,x ;
    tax
    inx
    lda #GATE1
    sta heap_read,x 
    ldx channel_playback_index,y
    inx
    stx channel_playback_index,y
    jmp tm_operator_next_note

tm_op_gate1
    ; flip to gate0 for next operation
    ldx channel_playback_index,y
    lda heap_read+1,x 
    cmp channel_playback_index,y
    bcc ._tm_op_gate1_backwards
    sta channel_playback_index,y
    lda #GATE0
    sta heap_read,x ; convert current to gate0
    jmp tm_operator_next_note
._tm_op_gate1_backwards
    tax
    lda #GATE0
    sta heap_read+1,x ; convert first to gate0
    ldx channel_playback_index,y
    lda #SKIP
    sta heap_read,x ; convert current to SKIP
    inx 
    stx channel_playback_index,y
    jmp tm_operator_next_note

tm_op_skip
    ; skip forward
    ldx channel_playback_index,y
    inx
    lda heap_read,x
    cmp channel_playback_index,y
    bcs ._tm_op_skip_next ; only skip forward
    txa
._tm_op_skip_next
    sta channel_playback_index,y
    jmp tm_operator_next_note

tm_op_subcycle
    ; push new cycle context
    ldx channel_stack_frame,y
    dex
    dex
    lda tmp_operator
    and #VALUE_MASK
    sta tmp_operator
    sta channel_stack,x
    lda #0
    clc
._tm_speed_multiply_loop
    adc channel_stack+3,x ; get speed from enclosing cycle
    dec tmp_operator ; BUGBUG: crude multiply
    bpl ._tm_speed_multiply_loop
    sta channel_stack+1,x ; write new speed
    stx channel_stack_frame,y
    jmp tm_operator_next_note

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

._play_sample
    tay
    lda SAMPLE_OFFSET_TABLE,y
    clc
    adc audqx,x
    tay
    lda SAMPLE_FX_TABLE,y
    cmp #$ff
    beq ._tm_play_sample_rest
    sta audfx,x
    lda SAMPLE_CXVX_TABLE,y
    sta audvx,x
    lsr
    lsr
    lsr
    lsr
    sta audcx,x
    inc audqx,x
    jmp ._tm_update_note_return
._tm_play_sample_rest
    lda #0
    sta audvx,x
    jmp ._tm_update_note_return
standard_tuning
    lda channel_note,x
    beq ._tm_play_rest
    tay
    sec
    sbc #NOTE_SAMPLE
    bpl ._play_sample
    lda SCALE_AUDCX_TIUNA,y
    sta audcx,x
    ; force ring tuning to round freq based on fraction
    lda #128
    clc
    adc SCALE_FRAQ_TIUNA,y
    jmp ._tm_update_freq  
ring_tuning
    lda channel_note,x
    beq ._tm_play_rest
    tay
    sec
    sbc #NOTE_SAMPLE
    bpl ._play_sample
    lda SCALE_AUDCX_TIUNA,y
    sta audcx,x
    lda audqx,x
    clc
    adc SCALE_FRAQ_TIUNA,y
    sta audqx,x
._tm_update_freq
    lda #0    
    adc SCALE_AUDFX_TIUNA,y
._tm_save_freq
    sta audfx,x
    ; TODO: apply waveform?
    ; lda channel_timer_lo,x
    ; cmp #$30; BUGBUG Magic number
    ; lda channel_timer_hi,x
    ; sbc #0
    ; lda #15
    ; bcs ._tm_play_rest
    ; lda #0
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


TM_OPERATOR_TABLE_LO
    byte #<tm_op_skip
    byte #<tm_op_gate0
    byte #<tm_op_gate1
    byte #<tm_op_bcne
    byte #<tm_op_subcycle
    byte #<tm_op_subcycle
    byte #<tm_op_subcycle
    byte #<tm_op_subcycle
    
TM_OPERATOR_TABLE_HI
    byte #>tm_op_skip
    byte #>tm_op_gate0
    byte #>tm_op_gate1
    byte #>tm_op_bcne
    byte #>tm_op_subcycle
    byte #>tm_op_subcycle
    byte #>tm_op_subcycle
    byte #>tm_op_subcycle
