



    MAC DRAW_PROGRAM
        SET_X 0, 43
        SET_X 1, 51
        sta WSYNC
        sta HMOVE
        lda #3
        sta NUSIZ0
        sta NUSIZ1
        sta VDELP0
        sta VDELP1

        lda #13
        sta tmp_blit_rows_left

        lda #1
        sta tmp_channel_speed
        lda #$ff
        pha
        ldx #$80
._draw_board_rows_loop
        ldy #11
._draw_board_layout_loop
        lda tmp_channel_speed 
        bmi ._draw_board_stop_layout
        dec tmp_channel_speed
        bpl ._draw_board_next_char
        pla
        bmi ._draw_board_stop_layout
        sta tmp_channel_speed
        lda #>FONT_0
        sta display_address,y
        dey
        pla
        sta display_address,y
        dey
        bmi ._draw_board_end_layout
        bpl ._draw_board_layout_loop
._draw_board_stop_layout
        lda #>FONT_1
        sta display_address,y
        dey
        lda #<BLANK
        sta display_address,y
        dey
        bpl ._draw_board_stop_layout
        bmi ._draw_board_end_layout

._draw_board_next_char
        lda #>FONT_0
        sta display_address,y
        dey
        lda $00,x
        bpl ._draw_board_literal
        sta tmp_operator
        and #OPERAND_MASK
        cmp #CHOOSE
        bne ._draw_check_op
        lda #<CHOOSE_END
        pha
        lda tmp_channel_speed
        pha
        lda tmp_operator
        and #VALUE_MASK
        sta tmp_channel_speed
        inx
        lda #CHOOSE_START_INDEX
        bpl ._draw_board_shift
._draw_check_op
        cmp #MULTIPLY
        bne ._draw_subcycle
._draw_multiply
        lda #<BLANK
        pha
        lda tmp_channel_speed
        pha
        lda #1
        sta tmp_channel_speed
        inx
        lda tmp_operator
        and #VALUE_MASK
        clc 
        adc #MULTIPLY_0_INDEX
        bpl ._draw_board_shift
._draw_subcycle
        lda #<SUBCYCLE_END
        pha
        lda tmp_channel_speed
        pha
        lda tmp_operator
        and #VALUE_MASK 
        sta tmp_channel_speed
        lda #SUBCYCLE_START_INDEX
._draw_board_literal
        cpx channel_playback_index_0
        beq ._draw_board_invert
        cpx channel_playback_index_1
        bne ._draw_board_shift
._draw_board_invert
        clc
        adc #INV_OFFSET
._draw_board_shift
        asl
        asl
        asl
        sta display_address,y
        inx
        dey
        bmi ._draw_board_end_layout
        jmp ._draw_board_layout_loop

._draw_board_end_layout
        stx tmp_blit_rows_count ; BUGBUG: bad name
        ; protect stack
        tsx
        stx tmp_save_stack

        ldy #5
._draw_board_blit_loop
        lda FONT_GRADIENT,y
        sta COLUP0
        sta COLUP1
        lda (display_address_0),y   ;5    7
        sta WSYNC                   ;------
        sta GRP0                    ;3    3
        lda (display_address_1),y   ;5    7
        sta GRP1                    ;3   10
        lda (display_address_2),y   ;5   14
        sta GRP0                    ;3   17
        lax (display_address_5),y   ;5   21
        txs
        lax (display_address_3),y   ;5   25
        lda (display_address_4),y   ;5   32   
        stx GRP1                    ;3   41
        tsx
        sta GRP0                    ;3   33
        stx GRP1                    ;3   36
        sta GRP0                    ;3   39
        dey                         ;5   44
        bpl ._draw_board_blit_loop   ;2*  46
        sta WSYNC
        lda #0
        sta GRP0                    ;3   33
        sta GRP1                    ;3   36
        sta GRP0                    ;3   39
        ; restore stack
        ldx tmp_save_stack
        txs
        ; next
        ldx tmp_blit_rows_count
        dec tmp_blit_rows_left
        bmi ._draw_board_end 
        jmp ._draw_board_rows_loop
._draw_board_end
        lda #0
        sta VDELP0
        sta VDELP1
    ENDM