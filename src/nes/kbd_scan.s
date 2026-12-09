; Family BASIC keyboard scan (Famicom expansion port).
;
; $4016 writes: bit 0 resets to row 0, bit 1 selects the column (going from 1 to 0 steps to the
; next row), bit 2 enables the matrix. $4017 D1-D4 read the selected row and column's 4 keys, 0
; while held. Rows 0-8 have keys; row 9 has none. See keyboard.c for the key names.
;
; Detection: without a keyboard nothing pulls D1-D4 up, so every key would read as held, which a
; real keyboard can't do. So the keyboard is absent if D1 and D2 of both columns read held in
; all nine rows (D3 and D4 aren't checked: a Vaus on port 2 drives them). Lode Runner's check,
; stepping on to the keyless row 9, upsets FCEUmm: the next scan then misses row 0's D1 and D2
; (F8 and RETURN).

        .export     _read_keyboard, _kbd_rows
        .include    "nes.inc"

        .segment "BSS"
; one byte a row: column 0's D1-D4 in bits 0-3, column 1's in bits 4-7; 1 = held
_kbd_rows:      .res 9

        .zeropage
kbd_col0:       .res 1

        .segment "HICODE"

; ~50 cycles after each column select for the keyboard's outputs to settle (Family BASIC and the
; FDS BIOS wait about that long; the matrix has parasitic capacitance)
.macro Settle
        ldy     #9
:       dey
        bne     :-
.endmacro

; uint8_t read_keyboard(void): scans the matrix into kbd_rows; returns 1 if a keyboard answered,
; 0 if not (kbd_rows is then all 0). Leaves the matrix disabled.
.proc _read_keyboard
        lda     #$05                    ; row 0, column 0, enabled
        sta     JOY1
        Settle
        ldx     #0
@row:
        lda     #$04                    ; column 0 (and the next row, after column 1)
        sta     JOY1
        Settle
        lda     JOY2
        eor     #$1E                    ; 1 = held
        and     #$1E
        lsr
        sta     kbd_col0
        lda     #$06                    ; column 1
        sta     JOY1
        Settle
        lda     JOY2
        eor     #$1E
        and     #$1E
        asl
        asl
        asl
        ora     kbd_col0
        sta     _kbd_rows, x
        inx
        cpx     #9
        bne     @row
        lda     #$00                    ; matrix off
        sta     JOY1
        ; absent if D1 and D2 of both columns read held in every row
        lda     #$33
        ldx     #8
@all:
        and     _kbd_rows, x
        dex
        bpl     @all
        cmp     #$33
        beq     @absent
        lda     #1
        ldx     #0
        rts
@absent:
        lda     #$00
        sta     JOY1
        ldx     #8
@clear:
        sta     _kbd_rows, x
        dex
        bpl     @clear
        ldx     #0
        rts
.endproc
