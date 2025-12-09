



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

        lda #1                        ;2  23
        sta tmp_channel_speed         ;3  26
        lda #$ff                      ;2  28
        pha                           ;3  31
        ldx #$80                      ;2  33
._draw_board_rows_loop
        ; put check here
        ldy #11                       ;2  35
._draw_board_layout_loop
        lda tmp_channel_speed         ;3  38 
        bmi ._draw_board_stop_layout  ;2  40
        dec tmp_channel_speed         ;5  45
        bpl ._draw_board_next_char    ;2  47
        pla                           ;4  51
        bmi ._draw_board_stop_layout  ;2  53
        sta tmp_channel_speed         ;3  55
        lda #>CHOOSE_END              ;2  57
        sta display_address,y         ;5  62
        dey                           ;2  64
        pla                           ;4  68
        sta display_address,y         ;5  73
        dey                           ;2  75
        bmi ._draw_board_end_layout   ;2  77
        bpl ._draw_board_layout_loop  ;3  --
._draw_board_stop_layout
        lda #>FONT_1                  ;2  43
        sta display_address,y         ;5  48
        dey                           ;2  50
        lda #<BLANK                   ;2  52
        sta display_address,y         ;5  57
        dey                           ;2  59
        bpl ._draw_board_stop_layout  ;2  61
        bmi ._draw_board_end_layout   ;3  --

._draw_board_next_char
        lda $00,x                     ;4  61
        bpl ._draw_board_literal      ;2  63
        sta tmp_operator              ;3  66
        and #OPERAND_MASK             ;2  68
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
        bpl ._draw_board_shift
._draw_board_literal
        beq ._draw_board_skip_offset
        sec 
        sbc #NOTE_B_2
._draw_board_skip_offset
        cpx channel_playback_index_0
        beq ._draw_board_invert
        cpx channel_playback_index_1
        bne ._draw_board_shift
._draw_board_invert
        lda #CURSOR_INDEX
._draw_board_shift
        asl
        asl
        asl
        sta display_address-1,y
        lda #>FONT_0 
        adc #0
        sta display_address,y
        inx
        dey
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