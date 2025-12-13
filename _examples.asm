
        align 256


EXAMPLE_DATA

; Korobeiniki aka "The Tetris Song"
EXAMPLE_KOROBEINIKI_START = . - EXAMPLE_DATA
        byte CHOOSE + 8, 0

        byte SUBCYCLE + 4
        byte NOTE_E_5
        byte SUBCYCLE + 2
        byte NOTE_B_4, NOTE_C_5 
        byte NOTE_D_5
        byte SUBCYCLE + 2
        byte NOTE_C_5, NOTE_B_4

        byte SUBCYCLE + 4
        byte NOTE_A_4
        byte SUBCYCLE + 2
        byte NOTE_A_4, NOTE_C_5 
        byte NOTE_E_5
        byte SUBCYCLE + 2
        byte NOTE_D_5, NOTE_C_5

        byte SUBCYCLE + 4
        byte NOTE_B_4
        byte SUBCYCLE + 2
        byte NOTE____, NOTE_C_5 
        byte NOTE_D_5, NOTE_E_5

        byte SUBCYCLE + 4
        byte NOTE_C_5, NOTE_A_4, NOTE_A_4, NOTE____

        byte SUBCYCLE + 4
        byte SUBCYCLE + 2
        byte NOTE____, NOTE_D_5
        byte SUBCYCLE + 2
        byte NOTE____, NOTE_F_5 
        byte NOTE_A_5
        byte SUBCYCLE + 2
        byte NOTE_G_5, NOTE_F_5

        byte SUBCYCLE + 4
        byte NOTE_E_5
        byte SUBCYCLE + 2
        byte NOTE____, NOTE_C_5 
        byte NOTE_E_5
        byte SUBCYCLE + 2
        byte NOTE_D_5, NOTE_C_5

        byte SUBCYCLE + 4
        byte NOTE_B_4
        byte SUBCYCLE + 2
        byte NOTE_B_4, NOTE_C_5 
        byte NOTE_D_5, NOTE_E_5

        byte SUBCYCLE + 4
        byte NOTE_C_5, NOTE_A_4
        byte NOTE_A_4, NOTE____
EXAMPLE_KOROBEINIKI_END = . - EXAMPLE_DATA - 1


; basic scale
EXAMPLE_SCALE_START = . - EXAMPLE_DATA
        byte CHOOSE + 12, 0
        byte SUBCYCLE + 4
        byte NOTE_C_3, NOTE_Cs3, NOTE_D_3, NOTE_Ds3
        byte SUBCYCLE + 4
        byte NOTE_E_3, NOTE_F_3, NOTE_Fs3, NOTE_G_3
        byte SUBCYCLE + 4
        byte NOTE_Gs3, NOTE_A_3, NOTE_As3, NOTE_B_3
        byte SUBCYCLE + 4
        byte NOTE_C_4, NOTE_Cs4, NOTE_D_4, NOTE_Ds4
        byte SUBCYCLE + 4
        byte NOTE_E_4, NOTE_F_4, NOTE_Fs4, NOTE_G_4
        byte SUBCYCLE + 4
        byte NOTE_Gs4, NOTE_A_4, NOTE_As4, NOTE_B_4
        byte SUBCYCLE + 4
        byte NOTE_C_5, NOTE_Cs5, NOTE_D_5, NOTE_Ds5
        byte SUBCYCLE + 4
        byte NOTE_E_5, NOTE_F_5, NOTE_Fs5, NOTE_G_5
        byte SUBCYCLE + 4
        byte NOTE_Gs5, NOTE_A_5, NOTE_As5, NOTE_B_5
        byte SUBCYCLE + 4
        byte NOTE_C_6, NOTE_Cs6, NOTE_D_6, NOTE_Ds6
        byte SUBCYCLE + 4
        byte NOTE_E_6, NOTE_F_6, NOTE_Fs6, NOTE_G_6
        byte SUBCYCLE + 4
        byte NOTE_Gs6, NOTE_A_6, NOTE_As6, NOTE_B_6
EXAMPLE_SCALE_END = . - EXAMPLE_DATA - 1

; 4 kicks
EXAMPLE_4_ON_THE_FLOOR_START = . - EXAMPLE_DATA
        byte MULTIPLY + 4, 0
        byte NOTE_KICK
EXAMPLE_4_ON_THE_FLOOR_END = . - EXAMPLE_DATA - 1

; simple pattern with alternator
EXAMPLE_CHOOSE_BEAT_START = . - EXAMPLE_DATA
        byte MULTIPLY + 4, 0
        byte SUBCYCLE + 2
        byte NOTE_KICK
        byte CHOOSE + 2, 0
        byte NOTE_HIHAT, NOTE_SNARE
EXAMPLE_CHOOSE_BEAT_END = . - EXAMPLE_DATA - 1


EXAMPLE_STARTS
        byte EXAMPLE_KOROBEINIKI_START
        byte EXAMPLE_SCALE_START
        byte EXAMPLE_4_ON_THE_FLOOR_START
        byte EXAMPLE_CHOOSE_BEAT_START
        
EXAMPLE_ENDS
        byte EXAMPLE_KOROBEINIKI_END
        byte EXAMPLE_SCALE_END
        byte EXAMPLE_4_ON_THE_FLOOR_END
        byte EXAMPLE_CHOOSE_BEAT_END
        
load_example
        ldx example
        lda EXAMPLE_ENDS,x
        tay
        sec
        sbc EXAMPLE_STARTS,x
        tax
._copy_pattern_loop
        lda EXAMPLE_DATA,y
        sta heap_write,x
        dey
        dex
        bpl ._copy_pattern_loop        
        rts