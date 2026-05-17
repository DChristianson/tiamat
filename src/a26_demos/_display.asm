
    MAC DRAW_CHARACTER
        asl                           ;2
        asl                           ;2
        asl                           ;2
        sta {1}                       ;3
        lda #>FONT_0                  ;2
        adc #0                        ;2
        sta {1}+1                     ;3
    ENDM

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
        stx tmp_blit_rows_count 
._draw_board_rows_loop
        ; put check here
        lda display_read,x            ;4   4
        DRAW_CHARACTER display_address_0
        lda display_read+1,x            ;4   4
        DRAW_CHARACTER display_address_1
        lda display_read+2,x            ;4   4
        DRAW_CHARACTER display_address_2
        lda display_read+3,x            ;4   4
        DRAW_CHARACTER display_address_3
        lda display_read+4,x            ;4   4
        DRAW_CHARACTER display_address_4
        lda display_read+5,x            ;4   4
        DRAW_CHARACTER display_address_5

        ; next row
        txa
        clc
        adc #6
        sta tmp_blit_rows_count

        ; channel 0 cursor
        sec
        sbc channel_display_index_0
        bmi ._draw_skip_cursor
        cmp #7
        bpl ._draw_skip_cursor
        asl
        tax
        lda #<CURSOR
        sta display_address-2,x
        lda #>CURSOR
        sta display_address-1,x
._draw_skip_cursor      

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