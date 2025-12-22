
        align 256


EXAMPLE_DATA

; Korobeiniki aka "The Tetris Song"
EXAMPLE_KOROBEINIKI_START = . - EXAMPLE_DATA
    byte 53, 29, 53, 24, 25, 54, 27, 53, 25, 24, 54, 54 ; [ e5 [ b4 c5 ] d5 [ c5 b4 ] ]
    byte 53, 22, 53, 22, 25, 54, 29, 53, 27, 25, 54, 54 ; [ a4 [ a4 c5 ] e5 [ d5 c5 ] ]
    byte 53, 24, 53, 0, 25, 54, 27, 29, 54 ; [ b4 [ ~ c5 ] d5 e5 ]
    byte 53, 25, 22, 22, 0, 54 ; [ c5 a4 a4 ~ ]
    byte 53, 53, 0, 27, 54, 53, 0, 30, 54, 34, 53, 32, 30, 54, 54 ; [ [ ~ d5 ] [ ~ f5 ] a5 [ g5 f5 ] ]
    byte 53, 29, 53, 0, 25, 54, 29, 53, 27, 25, 54, 54 ; [ e5 [ ~ c5 ] e5 [ d5 c5 ] ]
    byte 53, 24, 53, 24, 25, 54, 27, 29, 54 ; [ b4 [ b4 c5 ] d5 e5 ]
    byte 53, 25, 22, 22, 0, 54 ; [ c5 a4 a4 ~ ]
EXAMPLE_KOROBEINIKI_END = . - EXAMPLE_DATA - 1

; basic scale
EXAMPLE_SCALE_START = . - EXAMPLE_DATA
    byte 53, 1, 2, 3, 4, 54 ; [ C3 Cs3 D3 Ds3 ]
    byte 53, 5, 6, 7, 8, 54 ; [ E3 F3 Fs3 G3 ]
    byte 53, 9, 10, 11, 12, 54 ; [ Gs3 A3 As3 B3 ]
    byte 53, 13, 14, 15, 16, 54 ; [ C4 Cs4 D4 Ds4 ]
    byte 53, 17, 18, 19, 20, 54 ; [ E4 F4 Fs4 G4 ]
    byte 53, 21, 22, 23, 24, 54 ; [ Gs4 A4 As4 B4 ]
    byte 53, 25, 26, 27, 28, 54 ; [ C5 Cs5 D5 Ds5 ]
    byte 53, 29, 30, 31, 32, 54 ; [ E5 F5 Fs5 G5 ]
    byte 53, 33, 34, 35, 36, 54 ; [ Gs5 A5 As5 B5 ]
    byte 53, 37, 38, 39, 40, 54 ; [ C6 Cs6 D6 Ds6 ]
    byte 53, 41, 42, 43, 44, 54 ; [ E6 F6 Fs6 G6 ]
    byte 53, 45, 46, 47, 48, 54 ; [ Gs6 A6 As6 B6 ]
EXAMPLE_SCALE_END = . - EXAMPLE_DATA - 1

EXAMPLE_ENTERTAINER_START = . - EXAMPLE_DATA
    byte 53, 27, 29, 25, 22, 54 ; [ D5 E5 C5 A4 ]
    byte 53, 22, 24, 20, 20, 54 ; [ A4 B4 G4 G4 ]
    byte 53, 15, 17, 13, 10, 54 ; [ D4 E4 C4 A3 ]
    byte 53, 10, 12, 8, 8, 54 ; [ A3 B3 G3 G3 ]
    byte 53, 15, 17, 13, 10, 54 ; [ D4 E4 C4 A3 ]
    byte 53, 10, 12, 10, 9, 54 ; [ A3 B3 A3 Gs3 ]
    byte 53, 8, 8, 0, 0, 54 ; [ G3 G3 ~ ~ ]
EXAMPLE_ENTERTAINER_END = . - EXAMPLE_DATA - 1
    ; 42 bytes

; 4 kicks
EXAMPLE_4_ON_THE_FLOOR_START = . - EXAMPLE_DATA
    byte 59, 50 ; 4x kd
EXAMPLE_4_ON_THE_FLOOR_END = . - EXAMPLE_DATA - 1

; simple pattern with alternator
EXAMPLE_CHOOSE_BEAT_START = . - EXAMPLE_DATA
    byte 59, 53, 50, 55, 51, 52, 56, 54 ; 4x [ kd < hh sn > ]
EXAMPLE_CHOOSE_BEAT_END = . - EXAMPLE_DATA - 1

EXAMPLE_STARTS
        byte EXAMPLE_KOROBEINIKI_START
        byte EXAMPLE_ENTERTAINER_START
        ; byte EXAMPLE_SCALE_START
        byte EXAMPLE_4_ON_THE_FLOOR_START
        byte EXAMPLE_CHOOSE_BEAT_START
        
EXAMPLE_ENDS
        byte EXAMPLE_KOROBEINIKI_END
        byte EXAMPLE_ENTERTAINER_END
        ; byte EXAMPLE_SCALE_END
        byte EXAMPLE_4_ON_THE_FLOOR_END
        byte EXAMPLE_CHOOSE_BEAT_END
        
load_example
        ldx example
        lda EXAMPLE_ENDS,x
        tay
        sec
        sbc EXAMPLE_STARTS,x
        sta tmp_blit_rows_count

        ldx #128
        lda #BLANK_INDEX
._copy_blank_loop
        dex
        cpx tmp_blit_rows_count
        sta display_write,x
        bne ._copy_blank_loop
._copy_pattern_loop
        lda EXAMPLE_DATA,y
        sta display_write,x
        dey
        dex
        bpl ._copy_pattern_loop        
        rts