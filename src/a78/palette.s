        .include "atari7800.inc"

        .export         _set_palette

        .rodata

PAGE_THEME_PALETTE_PANEL:
    .byte 1, 160, 16, 161, 1, 162, 1, 2, 1, 17, 2, 1, 2, 17, 1, 1

PAGE_THEME_PALETTE_TEXT:
    .byte 15, 14, 14, 14, 63, 14, 14, 14, 14, 14, 14, 13, 14, 14, 14, 15

; This routine sets audio state

_set_palette:
    tax

    lda PAGE_THEME_PALETTE_PANEL,x
    sta BKGRND
    lda PAGE_THEME_PALETTE_TEXT,x
    sta P0C1
    rts
