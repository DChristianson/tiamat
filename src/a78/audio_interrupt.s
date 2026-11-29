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
        .exportzp _input0_latch
        .exportzp _input1_latch
        .exportzp _paddle_dump
    .zeropage

_shadow_a:
    .res 1
_shadow_x:
    .res 1
; handler doesn't use y
;_shadow_y:
;    .res 1
_calls:
    .res 1
_input0_latch:
    .res 1
_input1_latch:
    .res 1
; nonzero = main loop has dumped the paddle caps (VBLANK D7=1); next NMI releases them
_paddle_dump:
    .res 1
; NMIs since the paddle caps were released (saturates at 255)
_paddle_count:
    .res 1

        .data

NMIHandler:
    sta _shadow_a     ; save a, x, y registers
    stx _shadow_x
    ; sty _shadow_y unused
    inc _calls        ; track call rate
; paddles: the main loop dumps the caps in vblank every other frame and sets
; _paddle_dump; the first DLI after that releases them so they charge over ~2
; frames. Each latch ends up holding the last NMI count at which its INPTx was
; still uncharged, i.e. the paddle position.
    lda _paddle_dump
    beq _tm_paddle_tick
    ldx #0
    stx VBLANK
    stx _paddle_dump
    stx _paddle_count
    stx _input0_latch
    stx _input1_latch
    beq _tm_paddle_check_end ; always
_tm_paddle_tick:
    ldx _paddle_count
    inx
    bne _tm_paddle_count_update; saturate at 255
    dex
_tm_paddle_count_update:
    stx _paddle_count
    lda INPT0
    bmi _tm_check_p1
    stx _input0_latch
_tm_check_p1:
    lda INPT1
    bmi _tm_paddle_check_end
    stx _input1_latch
_tm_paddle_check_end:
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
    ; ldy _shadow_y ; unused
    rti           