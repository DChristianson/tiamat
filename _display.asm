

display_update
        lda #1
        sta tmp_display_counter 
        lda #$ff
        pha

        ldx #0
        ldy #0
._display_prepare_loop
        lda tmp_display_counter
        bmi ._display_prepare_end
        dec tmp_display_counter
        bpl ._display_next_command
        pla 
        bmi ._display_prepare_end
        sta tmp_display_counter
        pla
        sta display_write,y
        iny
        bpl ._display_prepare_loop
        bmi ._display_prepare_end

._display_next_command
        lda heap_read,x 
        beq ._display_rest
        bpl ._display_note
        ; handle a command
        inx
        sta tmp_operator
        and #OPERAND_MASK 
        cmp #CHOOSE
        bne ._display_check_op
        lda #CHOOSE_START_INDEX
        sta display_write,y
        iny
        inx
        lda #CHOOSE_END_INDEX
        jmp .display_push_cycle
._display_check_op
        cmp #MULTIPLY
        bne ._draw_subcycle
._draw_multiply
        ; BUGBUG: TODO: do multiplier
        beq ._display_prepare_loop
._draw_subcycle
        lda #SUBCYCLE_START_INDEX
        sta display_write,y
        iny
        lda #SUBCYCLE_END_INDEX
.display_push_cycle
        pha
        lda tmp_display_counter
        pha
        lda tmp_operator
        and #VALUE_MASK
        sta tmp_display_counter
        bpl ._display_prepare_loop
        
._display_note
        ; display a note
        sec
        sbc #NOTE_B_2 ; currently only can show from C3
._display_rest
        sta display_write,y
        iny
        inx
        bpl ._display_prepare_loop        

._display_prepare_end
        ; write -1 to display
        lda #$ff
        sta display_write,y
        rts

    MAC DRAW_PROGRAM
        SET_X 0, 43
        SET_X 1, 51
        sta WSYNC                     ;-----
        sta HMOVE                     ;3   3
        lda #3                        ;2   5
        sta NUSIZ0                    ;3   8
        sta NUSIZ1                    ;3  11
        sta VDELP0                    ;3  14
        sta VDELP1                    ;3  17

        lda #13                       ;2  19
        sta tmp_blit_rows_left        ;3  21

        ldx #0                        ;2  33
._draw_board_rows_loop
        ; put check here
        ldy #11                       ;2  35
._draw_board_layout_loop
        lda display_read,x
        inx
        cmp #$ff
        beq ._draw_board_blank_layout
        asl
        asl
        asl
        sta display_address-1,y        
        lda #>FONT_0
        adc #0
        sta display_address,y
        dey
        dey
        bpl ._draw_board_layout_loop
        bmi ._draw_board_end_layout

._draw_board_blank_layout
        lda #>BLANK
        sta display_address,y
        dey
        lda #<BLANK
        sta display_address,y
        dey
        bpl ._draw_board_blank_layout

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