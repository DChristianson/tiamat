MENU_OPTIONS
MENU_00
    byte $0,$ee,$aa,$aa,$aa,$aa,$aa,$ee; 8
MENU_01
    byte $0,$ee,$a4,$a4,$a4,$a4,$a4,$ec; 8
MENU_02
    byte $0,$ee,$a8,$a8,$ae,$a2,$a2,$ee; 8
MENU_03
    byte $0,$ee,$a2,$a2,$a6,$a2,$a2,$ee; 8
MENU_04
    byte $0,$e2,$a2,$a2,$ae,$aa,$aa,$ea; 8
MENU_05
    byte $0,$ee,$a2,$a2,$ae,$a8,$a8,$ee; 8
MENU_06
    byte $0,$ee,$aa,$aa,$ae,$a8,$a8,$ee; 8
MENU_07
    byte $0,$e2,$a2,$a2,$a2,$a2,$a2,$ee; 8
MENU_SO__
    byte $0,$ee,$2a,$2a,$ea,$8a,$8a,$ee; 8
MENU___NG
    byte $0,$ae,$aa,$aa,$aa,$a8,$a8,$ee; 8
MENU_TO__
    byte $0,$4e,$4a,$4a,$4a,$4a,$4a,$ee; 8
MENU___NE
    byte $0,$ae,$a8,$a8,$ae,$aa,$aa,$ee; 8

    MAC DRAW_MENU
            lda #28
            ldx #0
            jsr resp_obj
            lda #36
            ldx #1           
            jsr resp_obj
            sta WSYNC
            sta HMOVE
            lda #4
            sta NUSIZ0
            sta NUSIZ1

            ldy #7
._draw_menu_loop
            sta WSYNC
            lda #YELLOW
            sta COLUP0
            sta COLUP1
            lda MENU_SO__,y
            sta GRP0
            lda MENU___NG,y
            sta GRP1

            SLEEP 10
            lda #RED
            sta COLUP0
            sta COLUP1

            lda MENU_TO__,y
            sta GRP0
            lda MENU___NE,y
            sta GRP1
            dey
            bpl ._draw_menu_loop

            ; recolor
            lda #YELLOW
            sta COLUP0

            ; set example option
            lda example
            asl
            asl
            asl
            adc #<MENU_OPTIONS
            sta display_address_0
            lda #>MENU_OPTIONS
            sta display_address_0+1

            ; set tuning option (channel 0 only)
            lda channel_tuning_0
            asl
            asl
            asl
            adc #<MENU_OPTIONS
            sta display_address_1
            lda #>MENU_OPTIONS
            sta display_address_1+1

            ; reposition
            lda #0
            sta NUSIZ0
            sta NUSIZ1
            lda #$c0
            sta HMP0
            lda #96
            ldx #1           
            jsr resp_obj
            sta WSYNC
            sta HMOVE

            ldx cursor
            ldy #7
._draw_options_loop
            sta WSYNC
            lda (display_address_0),y
            cpx #0
            bne ._draw_options_song
            eor #$ff
._draw_options_song
            sta GRP0
            lda (display_address_1),y
            cpx #1
            bne ._draw_options_tone
            eor #$ff
._draw_options_tone
            sta GRP1
            dey
            bpl ._draw_options_loop
            lda #0
            sta GRP0
            sta GRP1
            sta GRP0

    ENDM