; 2600 copy of src/a78/audio_interrupt.s for the ca65 demos (notetest.s, portamento.s).
;
; This handler updates TIA hardware registers based on fractional tuning parameters
; set by the update_audio routine. These exported labels are directly embedded into
; the code, which is meant to be loaded into ram.
;
; The 2600 has no interrupts, so the demos call this with jsr every few scanlines
; instead of a display list interrupt. Differences from the 7800 version:
; - returns with rts instead of rti
; - doesn't save or restore registers: it clobbers A and the flags, and leaves X and Y
; - doesn't count calls in _calls

        .include "atari2600.inc"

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

        .data

; 46 cycles including the caller's jsr
NMIHandler:

; write audf0
_audq0_lda:
    lda #0            ; 2  2
    clc               ; 2  4
_audfq0_adc:
    adc #0            ; 2  6
    sta _audq0        ; 4 10
_audf0_lda:
    lda #0            ; 2 12
    adc #0            ; 2 14
    sta AUDF0         ; 3 17
; write audf1
_audq1_lda:
    lda #0            ; 2 19
    clc               ; 2 21
_audfq1_adc:
    adc #0            ; 2 23
    sta _audq1        ; 4 27
_audf1_lda:
    lda #0            ; 2 29
    adc #0            ; 2 31
    sta AUDF1         ; 3 34
    rts               ; 6 40  (+6 for the jsr)
