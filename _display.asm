


    MAC DRAW_PROGRAM
        SET_X 0, 43
        SET_X 1, 51

        ; protect stack
        tsx
        stx tmp_save_stack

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
        cpx channel_display_index_0
        beq ._draw_board_cursor
        cpx channel_display_index_1
        bne ._draw_board_symbol
._draw_board_cursor
        lda #CURSOR_INDEX
._draw_board_symbol
        inx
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

        stx tmp_blit_rows_count ; BUGBUG: bad name

        ldy #8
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
        bpl ._draw_board_blit_loop  ;2*  46
        sta WSYNC
        lda #0
        sta GRP0                    ;3   33
        sta GRP1                    ;3   36
        sta GRP0                    ;3   39
        ; next
        ldx tmp_blit_rows_count
        dec tmp_blit_rows_left
        bmi ._draw_board_end 
        jmp ._draw_board_rows_loop
._draw_board_end
        ; restore stack
        ldx tmp_save_stack
        txs
        lda #0
        sta VDELP0
        sta VDELP1
    ENDM