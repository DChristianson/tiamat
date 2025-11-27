        align 256

FONT_0
SYMBOL_N___
    byte $0,$0,$f8,$0,$0,$0,$0,$0; 8
SYMBOL_N_A5
    byte $ee,$a2,$ee,$28,$ce,$0,$0,$0; 8
SYMBOL_N_G5
    byte $ce,$22,$ee,$a8,$ee,$0,$0,$0; 8
SYMBOL_N_F5
    byte $8e,$82,$ce,$88,$6e,$0,$0,$0; 8
SYMBOL_N_E5
    byte $ee,$82,$ee,$a8,$ee,$0,$0,$0; 8
SYMBOL_N_D5
    byte $ee,$a2,$ae,$e8,$2e,$0,$0,$0; 8
SYMBOL_N_C5
    byte $ee,$82,$8e,$e8,$e,$0,$0,$0; 8
SYMBOL_N_B4
    byte $e2,$a2,$ae,$ea,$8a,$0,$0,$0; 8
SYMBOL_N_A4
    byte $e2,$a2,$ee,$2a,$ca,$0,$0,$0; 8
SYMBOL_N_KD
    byte $ae,$aa,$ce,$a2,$82,$0,$0,$0; 8
SYMBOL_N_HH
    byte $aa,$aa,$ee,$88,$88,$0,$0,$0; 8
SYMBOL_N_SN
    byte $ea,$2a,$ea,$8a,$ec,$0,$0,$0; 8
SUBCYCLE_START
    byte $38,$20,$20,$20,$38,$0,$0,$0; 8
SUBCYCLE_END
    byte $38,$8,$8,$8,$38,$0,$0,$0; 8
CHOOSE_START
    byte $8,$10,$20,$10,$8,$0,$0,$0; 8
CHOOSE_END
    byte $10,$8,$4,$8,$10,$0,$0,$0; 8
MULT_2
    byte $ae,$a8,$4e,$a2,$ae,$0,$0,$0; 8
MULT_3
    byte $ae,$a2,$46,$a2,$ae,$0,$0,$0; 8
MULT_4
    byte $a2,$a2,$4e,$aa,$aa,$0,$0,$0; 8
CHANNEL
    byte $80,$40,$20,$10,$8,$0,$0,$0; 8
INV_SYMBOL_N___
    byte $fe,$fe,$6,$fe,$fe,$fe,$fe,$fe; 8
INV_SYMBOL_N_A5
    byte $10,$5c,$10,$d6,$30,$fe,$fe,$fe; 8
INV_SYMBOL_N_G5
    byte $30,$dc,$10,$56,$10,$fe,$fe,$fe; 8
INV_SYMBOL_N_F5
    byte $70,$7c,$30,$76,$90,$fe,$fe,$fe; 8
INV_SYMBOL_N_E5
    byte $10,$7c,$10,$56,$10,$fe,$fe,$fe; 8
INV_SYMBOL_N_D5
    byte $10,$5c,$50,$16,$d0,$fe,$fe,$fe; 8
INV_SYMBOL_N_C5
    byte $10,$7c,$70,$16,$f0,$fe,$fe,$fe; 8
INV_SYMBOL_N_B4
    byte $1c,$5c,$50,$14,$74,$fe,$fe,$fe; 8
INV_SYMBOL_N_A4
    byte $1c,$5c,$10,$d4,$34,$fe,$fe,$fe; 8
INV_SYMBOL_N_KD
    byte $50,$54,$30,$5c,$7c,$fe,$fe,$fe; 8
INV_SYMBOL_N_HH
    byte $54,$54,$10,$76,$76,$fe,$fe,$fe; 8
INV_SYMBOL_N_SN
    byte $14,$d4,$14,$74,$12,$fe,$fe,$fe; 8

    align 256

FONT_1
BLANK
    byte $0,$0,$0,$0,$0,$0,$0,$0; 8



SUBCYCLE_START_INDEX = (SUBCYCLE_START - FONT_0) / 8
CHOOSE_START_INDEX = (CHOOSE_START - FONT_0) / 8
MULTIPLY_0_INDEX = (MULT_2 - FONT_0) / 8 - 2
INV_OFFSET = (INV_SYMBOL_N___ - FONT_0) / 8

FONT_GRADIENT
    byte $9e,$9c,$9a,$98,$96,$94