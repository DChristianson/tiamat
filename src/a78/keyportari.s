        .export         _get_key

    .zeropage

SWCHA    = $280    ;P0+P1 Joystick Directional Input             read-write

_key_restrainer:
	.byte 0

    .rodata

; emulators scan the ROM for this signature to enable KeyPortari input
_keyportari_autodetect:
    .byte "KEYPORTARI"

    .proc _get_key
    
    .byte $af, <SWCHA, >SWCHA ; lax SWCHA
    eor #$ff
    beq _key_up
    lda _key_restrainer
    beq _key_down
    ldx #$ff
_key_down:
    lda #$ff
_key_up:
    sta _key_restrainer
    txa
    rts

    .endproc