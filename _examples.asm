
; Korobeiniki
EXAMPLE_KOROBEINIKI_START
        byte CHOOSE + 8, 0

        byte SUBCYCLE + 4
        byte N_E5
        byte SUBCYCLE + 2
        byte N_B4, N_C5 
        byte N_D5
        byte SUBCYCLE + 2
        byte N_C5, N_B4

        byte SUBCYCLE + 4
        byte N_A4
        byte SUBCYCLE + 2
        byte N_A4, N_C5 
        byte N_E5
        byte SUBCYCLE + 2
        byte N_D5, N_C5

        byte SUBCYCLE + 4
        byte N_B4
        byte SUBCYCLE + 2
        byte N___, N_C5 
        byte N_D5, N_E5

        byte SUBCYCLE + 4
        byte N_C5, N_A4, N_A4, N___

        byte SUBCYCLE + 4
        byte SUBCYCLE + 2
        byte N___, N_D5
        byte SUBCYCLE + 2
        byte N___, N_F5 
        byte N_A5
        byte SUBCYCLE + 2
        byte N_G5, N_F5

        byte SUBCYCLE + 4
        byte N_E5
        byte SUBCYCLE + 2
        byte N___, N_C5 
        byte N_E5
        byte SUBCYCLE + 2
        byte N_D5, N_C5

        byte SUBCYCLE + 4
        byte N_B4
        byte SUBCYCLE + 2
        byte N_B4, N_C5 
        byte N_D5, N_E5

        byte SUBCYCLE + 4
        byte N_C5, N_A4
        byte N_A4, N___

EXAMPLE_KOROBEINIKI_END = . - EXAMPLE_KOROBEINIKI_START

; 4 kicks
EXAMPLE_4_ON_THE_FLOOR_START
        byte MULTIPLY + 4, 0
        byte N_KD
EXAMPLE_4_ON_THE_FLOOR_END = . - EXAMPLE_4_ON_THE_FLOOR_START

; simple pattern with alternator
EXAMPLE_CHOOSE_BEAT_START
        byte MULTIPLY + 4, 0
        byte SUBCYCLE + 2
        byte N_KD
        byte CHOOSE + 2, 0
        byte N_HH, N_SN
EXAMPLE_CHOOSE_BEAT_END = . - EXAMPLE_CHOOSE_BEAT_START

    MAC LOAD_EXAMPLE
        ldx #(EXAMPLE_{1}_END-1)
._copy_pattern_loop
        lda EXAMPLE_{1}_START,x
        sta heap,x
        dex
        bpl ._copy_pattern_loop        
    ENDM