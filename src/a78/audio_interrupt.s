; This NMI handler updates TIA hardware registers based on fractional tuning 
; parameters set by the update_audio routine. These exported labels
; are directly embedded into the code, which is meant to be loaded into ram;

        .include "atari7800.inc"

        .export         NMIHandler
        ; fractional tuning value (internal variable)
        .export _audq0 := _audq0_lda + 1
        .export _audq1 := _audq1_lda + 1
        ; Amount to increment tuning value (duty cycle)
        .export _audfq0 := _audfq0_adc + 1
        .export _audfq1 := _audfq1_adc + 1
        ; desired base frequency (+1 whenever tuning cycle increments)
        .export _audf0 := _audf0_lda + 1
        .export _audf1 := _audf1_lda + 1
        .exportzp _calls

    .zeropage

_shadow_a:
    .res 1
_shadow_x:
    .res 1
_shadow_y:
    .res 1
_calls:
    .res 1

        .data

NMIHandler:

    inc _calls        ; track call rate
    sta _shadow_a     ; save a, x, y registers
    stx _shadow_x
    sty _shadow_y
; write audf0
_audq0_lda:
    lda #0            ; 2  2     
    clc               ; 2  4
_audfq0_adc:
    adc #0            ; 2  6         
    sta _audq0        ; 3  9
_audf0_lda:
    lda #0            ; 2 11   
    adc #0            ; 2 13
    sta AUDF0         ; 3 16
; write audf1
_audq1_lda:
    lda #0            ; 2 18     
    clc               ; 2 20
_audfq1_adc:
    adc #0            ; 2 22         
    sta _audq1        ; 3 25
_audf1_lda:
    lda #0            ; 2 27 
    adc #0            ; 2 29
    sta AUDF1         ; 3 32
    lda _shadow_a     ; restore a,x,y registers
    ldx _shadow_x
    ldy _shadow_y
    rti           