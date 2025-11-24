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
BLANK
    byte $0,$0,$0,$0,$0,$0,$0,$0; 8
INV_SYMBOL_N___
    byte $ff,$ff,$7,$ff,$ff,$ff,$ff,$ff; 8
INV_SYMBOL_N_A5
    byte $11,$5d,$11,$d7,$31,$ff,$ff,$ff; 8
INV_SYMBOL_N_G5
    byte $31,$dd,$11,$57,$11,$ff,$ff,$ff; 8
INV_SYMBOL_N_F5
    byte $71,$7d,$31,$77,$91,$ff,$ff,$ff; 8
INV_SYMBOL_N_E5
    byte $11,$7d,$11,$57,$11,$ff,$ff,$ff; 8
INV_SYMBOL_N_D5
    byte $11,$5d,$51,$17,$d1,$ff,$ff,$ff; 8
INV_SYMBOL_N_C5
    byte $11,$7d,$71,$17,$f1,$ff,$ff,$ff; 8
INV_SYMBOL_N_B4
    byte $1d,$5d,$51,$15,$75,$ff,$ff,$ff; 8
INV_SYMBOL_N_A4
    byte $1d,$5d,$11,$d5,$35,$ff,$ff,$ff; 8
INV_SYMBOL_N_KD
    byte $51,$55,$31,$5d,$7d,$ff,$ff,$ff; 8
INV_SYMBOL_N_HH
    byte $55,$55,$11,$77,$77,$ff,$ff,$ff; 8
INV_SYMBOL_N_SN
    byte $15,$d5,$15,$75,$13,$ff,$ff,$ff; 8

SUBCYCLE_START_INDEX = (SUBCYCLE_START - FONT_0) / 8
CHOOSE_START_INDEX = (CHOOSE_START - FONT_0) / 8
MULTIPLY_0_INDEX = (MULT_2 - FONT_0) / 8 - 2
INV_OFFSET = (INV_SYMBOL_N___ - FONT_0) / 8

FONT_GRADIENT
    byte $9e,$9c,$9a,$98,$96,$94