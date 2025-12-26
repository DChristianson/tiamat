
        align 256


EXAMPLE_DATA

; Korobeiniki aka "The Tetris Song"
EXAMPLE_KOROBEINIKI_START = . - EXAMPLE_DATA
    byte 55, 29, 55, 24, 25, 56, 27, 55, 25, 24, 56, 56 ; [ e5 [ b4 c5 ] d5 [ c5 b4 ] ]
    byte 55, 22, 55, 22, 25, 56, 29, 55, 27, 25, 56, 56 ; [ a4 [ a4 c5 ] e5 [ d5 c5 ] ]
    byte 55, 24, 55, 0, 25, 56, 27, 29, 56 ; [ b4 [ ~ c5 ] d5 e5 ]
    byte 55, 25, 22, 22, 0, 56 ; [ c5 a4 a4 ~ ]
    byte 55, 55, 0, 27, 56, 55, 0, 30, 56, 34, 55, 32, 30, 56, 56 ; [ [ ~ d5 ] [ ~ f5 ] a5 [ g5 f5 ] ]
    byte 55, 29, 55, 0, 25, 56, 29, 55, 27, 25, 56, 56 ; [ e5 [ ~ c5 ] e5 [ d5 c5 ] ]
    byte 55, 24, 55, 24, 25, 56, 27, 29, 56 ; [ b4 [ b4 c5 ] d5 e5 ]
    byte 55, 25, 22, 22, 0, 56 ; [ c5 a4 a4 ~ ]
EXAMPLE_KOROBEINIKI_END = . - EXAMPLE_DATA - 1

; basic scale
EXAMPLE_SCALE_START = . - EXAMPLE_DATA
    byte 55, 1, 2, 3, 4, 5, 6, 7, 8, 56 ; [ C3 Cs3 D3 Ds3 E3 F3 Fs3 G3 ]
    byte 55, 9, 10, 11, 12, 13, 14, 15, 16, 56 ; [ Gs3 A3 As3 B3 C4 Cs4 D4 Ds4 ]
    byte 55, 17, 18, 19, 20, 21, 22, 23, 24, 56 ; [ E4 F4 Fs4 G4 Gs4 A4 As4 B4 ]
    byte 55, 25, 26, 27, 28, 29, 30, 31, 32, 56 ; [ C5 Cs5 D5 Ds5 E5 F5 Fs5 G5 ]
    byte 55, 33, 34, 35, 36, 37, 38, 39, 40, 56 ; [ Gs5 A5 As5 B5 C6 Cs6 D6 Ds6 ]
    byte 55, 41, 42, 43, 44, 45, 46, 47, 48, 56 ; [ E6 F6 Fs6 G6 Gs6 A6 As6 B6 ]
EXAMPLE_SCALE_END = . - EXAMPLE_DATA - 1

EXAMPLE_ENTERTAINER_START = . - EXAMPLE_DATA
    byte 55, 27, 29, 25, 22, 22, 24, 20, 20, 56 ; [ D5 E5 C5 A4 A4 B4 G4 G4 ]
    byte 55, 15, 17, 13, 10, 10, 12, 8, 8, 56 ; [ D4 E4 C4 A3 A3 B3 G3 G3 ]
    byte 55, 15, 17, 13, 10, 10, 12, 10, 9, 56 ; [ D4 E4 C4 A3 A3 B3 A3 Gs3 ]
    byte 55, 8, 8, 0, 0, 56 ; [ G3 G3 ~ ~ ]
EXAMPLE_ENTERTAINER_END = . - EXAMPLE_DATA - 1
    ; 42 bytes

; 4 kicks
EXAMPLE_4_ON_THE_FLOOR_START = . - EXAMPLE_DATA
    byte 61, 50 ; 4x kd
EXAMPLE_4_ON_THE_FLOOR_END = . - EXAMPLE_DATA - 1

; simple pattern with alternator
EXAMPLE_CHOOSE_BEAT_START = . - EXAMPLE_DATA
    byte 59, 55, 50, 57, 51, 52, 58, 56 ; 2x [ kd < hh sn > ]
EXAMPLE_CHOOSE_BEAT_END = . - EXAMPLE_DATA - 1

EXAMPLE_RINGTONE_START =. - EXAMPLE_DATA
    byte 55, 1, 10, 5, 5, 10, 5, 13, 13, 56 ; [ c3 a3 e3 e3 a3 e3 c4 c4 ]
    byte 55, 5, 13, 8, 8, 13, 8, 3, 3, 56 ; [ e3 c4 g3 g3 c4 g3 d3 d3 ]
    byte 55, 8, 3, 12, 12, 3, 12, 6, 6, 56 ; [ g3 d3 b3 b3 d3 b3 f3 f3 ]
    byte 55, 12, 6, 1, 1, 6, 1, 10, 10, 56 ; [ b3 f3 c3 c3 f3 c3 a3 a3 ]
EXAMPLE_RINGTONE_END = . - EXAMPLE_DATA - 1

EXAMPLE_ARP_START = . - EXAMPLE_DATA
    byte 59, 55, 15, 57, 7, 9, 58, 12, 57, 7, 9, 58, 56 ; 2x [ D4 < Fs3 Gs3 > B3 < Fs3 Gs3 > ]
    byte 55, 20, 12, 17, 12, 17, 10, 14, 10, 56 ; [ G4 B3 E4 B3 E4 A3 Cs4 A3 ]
EXAMPLE_ARP_END = . - EXAMPLE_DATA - 1

EXAMPLE_TABLA_START = . - EXAMPLE_DATA
    byte 55, 53, 54, 54, 53, 56 ; [ DHA DHIN DHIN DHA ]
EXAMPLE_TABLA_END = . - EXAMPLE_DATA - 1

EXAMPLE_STARTS
        byte EXAMPLE_KOROBEINIKI_START
        byte EXAMPLE_ENTERTAINER_START
        byte EXAMPLE_SCALE_START
        byte EXAMPLE_4_ON_THE_FLOOR_START
        byte EXAMPLE_CHOOSE_BEAT_START
        byte EXAMPLE_RINGTONE_START
        byte EXAMPLE_ARP_START
        byte EXAMPLE_TABLA_START
        
EXAMPLE_ENDS
        byte EXAMPLE_KOROBEINIKI_END
        byte EXAMPLE_ENTERTAINER_END
        byte EXAMPLE_SCALE_END
        byte EXAMPLE_4_ON_THE_FLOOR_END
        byte EXAMPLE_CHOOSE_BEAT_END
        byte EXAMPLE_RINGTONE_END
        byte EXAMPLE_ARP_END
        byte EXAMPLE_TABLA_END
        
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