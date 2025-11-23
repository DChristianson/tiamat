

blit_0 = $00
blit_1 = $01
blit_2 = $02
blit_3 = $03
blit_4 = $04
blit_5 = $05

    MAC DRAW_PROGRAM
        SET_X 0, 58
        SET_X 1, 66
        sta WSYNC
        sta HMOVE
        lda #3
        sta NUSIZ0
        sta NUSIZ1
        sta VDELP0
        sta VDELP1
        lda #11
        sta COLUP0

        ; preserve
        tsx
        stx tmp_save_stack

        lda #$80
.draw_board_rows_loop
        sta tmp_blit_rows_count
        lda #7
        sta tmp_blit_count
.draw_board_blit_loop
        ldx tmp_blit_rows_count
        lda blit_0,x                ;4    7
        sta WSYNC                   ;----
        SLEEP 2
        sta GRP0                    ;3    3
        lda blit_1,x              ;4    7
        sta GRP1                    ;3   10
        lda blit_2,x              ;4   14
        sta GRP0                    ;3   17
        ldy blit_3,x              ;4   21
        lda blit_5,x              ;4   25
        pha                         ;3   28
        lda blit_4,x              ;4   32   
        tax                         ;2   34
        pla                         ;4   38

        sty GRP1                    ;3   41
        stx GRP0                    ;3   33
        sta GRP1                    ;3   36
        sta GRP0                    ;3   39
        dec tmp_blit_count              ;5   44
        bpl .draw_board_blit_loop   ;2*  46
        sta WSYNC
        lda #0
        sta GRP0                    ;3   33
        sta GRP1                    ;3   36
        sta GRP0                    ;3   39
        sta WSYNC
        sta WSYNC
        lda tmp_blit_rows_count     ;5   51
        clc
        adc #6
        cmp #$c0
        bcc .draw_board_rows_loop   ;2*  53

        ; restore stack
        ldx tmp_save_stack
        txs

        lda #0
        sta VDELP0
        sta VDELP1
    ENDM