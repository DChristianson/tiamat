; Enkidu input test: an NES/Famicom ROM (NROM, mapper 0) that shows the raw state of the
; inputs the Enkidu port reads, so the web page's emulator setup can be checked by eye.
;
;   VAUS 1  Arkanoid controller on NES port 1: $4016 D4 serial position, D3 button
;   VAUS 2  Arkanoid controller on NES port 2: $4017 D4 serial position, D3 button
;   ROW 0-12 keyboard (Famicom expansion port), 2 columns x 4 keys a row: the Family BASIC
;           keyboard has 9 rows, the Subor keyboard 13. It scans 13 either way, to see what
;           rows 9-12 read with each.
;
; The Vaus position is shifted out MSB first and inverted; it is shown inverted back, so it
; rises as the knob turns clockwise. F means D3 was set on some read this frame.
; Keyboard keys read 0 when held; they are shown as # (held) or . (up), column 0's
; D1-D4 then column 1's D1-D4.
;
; The keyboard and Vaus 2 both answer on $4017 D1-D4. On hardware a disabled keyboard
; ($4016 bit 2 = 0) reads as 0 and leaves Vaus 2's bits alone, so the ROM reads the Vauses
; first, with the keyboard disabled. Stock FCEUmm overwrites D1-D4 with the keyboard matrix
; on every read, so VAUS 2 shows garbage there while the keyboard is attached; the fork fixes
; that for the Family BASIC keyboard, not for the Subor.
;
; 112 bytes of text is too much to copy in one vblank, so the NMI copies half the records
; each frame.

PPUCTRL   = $2000
PPUMASK   = $2001
PPUSTATUS = $2002
PPUSCROLL = $2005
PPUADDR   = $2006
PPUDATA   = $2007
DMC_FREQ  = $4010
JOY1      = $4016           ; write: strobe (bit 0), keyboard column (bit 1), enable (bit 2)
JOY2      = $4017           ; read: port 2 and expansion; write: APU frame counter

NT0       = $2000
VAUS_COL  = 11              ; where the hex value goes on the VAUS lines
KBD_COL   = 10              ; where the key bits go on the ROW lines
VAUS1_ROW = 4
VAUS2_ROW = 5
KBD_ROW   = 8               ; ROW 0's screen row
KBD_ROWS  = 13

.define NTADDR(row, col) (NT0 + (row) * 32 + (col))

.segment "HEADER"
    .byte "NES", $1A
    .byte 1                 ; 16 KB PRG-ROM
    .byte 1                 ; 8 KB CHR-ROM
    .byte $00, $00          ; mapper 0, horizontal mirroring, no battery
    .res 8, 0

.segment "ZEROPAGE"
nmi_count:  .res 1
ready:      .res 1          ; 1 = buf holds a new frame for the NMI to copy
vaus:       .res 2          ; position, ports 1 and 2
fire:       .res 2          ; D3 seen, ports 1 and 2
kbd:        .res KBD_ROWS * 2 ; $4017 & $1E for row 0 col 0, row 0 col 1, row 1 col 0, ...
half:       .res 1          ; which half of the records the NMI copies next
tmp:        .res 1
ptr:        .res 2

.segment "BSS"
; screen text for the NMI to copy, in the order of the rec_* tables
buf:        .res 4 + 4 + KBD_ROWS * 8

.segment "RODATA"
; lets a web page or tool recognize the ROM, like the 7800 cart's KEYPORTARI string
signature:  .byte "ENKIDU INPUT TEST", 0

hex_digits: .byte "0123456789ABCDEF"

palette:
    .byte $0F, $30, $28, $16    ; black, white, yellow, red
    .byte $0F, $30, $28, $16
    .byte $0F, $30, $28, $16
    .byte $0F, $30, $28, $16

; fixed text: PPU address (big-endian), then the text, 0-terminated; $FF ends the list
labels:
    .dbyt NTADDR(2, 7)
    .byte "ENKIDU INPUT TEST", 0
    .dbyt NTADDR(VAUS1_ROW, 2)
    .byte "VAUS 1  $", 0
    .dbyt NTADDR(VAUS2_ROW, 2)
    .byte "VAUS 2  $", 0
    .dbyt NTADDR(7, 2)
    .byte "KEYBOARD", 0
.repeat KBD_ROWS, r
    .dbyt NTADDR(KBD_ROW + r, 2)
  .if r < 10
    .byte " ROW ", '0' + r, 0
  .else
    .byte " ROW 1", '0' + r - 10, 0
  .endif
.endrepeat
    .dbyt NTADDR(22, 2)
    .byte "# KEY DOWN   F VAUS D3 SET", 0
    .dbyt NTADDR(24, 2)
    .byte "VAUS: NES PORTS 1 AND 2", 0
    .dbyt NTADDR(25, 2)
    .byte "KEYBOARD: EXPANSION PORT", 0
    .dbyt NTADDR(26, 2)
    .byte "FAMILY BASIC 0-8, SUBOR 0-12", 0
    .byte $FF

; the screen spots buf is copied to, one record per line, and where each starts in buf. The NMI
; copies records 0 to NREC_A - 1 one frame and the rest the next (56 bytes each)
NREC   = 2 + KBD_ROWS
NREC_A = 8
rec_hi:
    .byte >NTADDR(VAUS1_ROW, VAUS_COL), >NTADDR(VAUS2_ROW, VAUS_COL)
.repeat KBD_ROWS, r
    .byte >NTADDR(KBD_ROW + r, KBD_COL)
.endrepeat
rec_lo:
    .byte <NTADDR(VAUS1_ROW, VAUS_COL), <NTADDR(VAUS2_ROW, VAUS_COL)
.repeat KBD_ROWS, r
    .byte <NTADDR(KBD_ROW + r, KBD_COL)
.endrepeat
rec_len:
    .byte 4, 4
    .res KBD_ROWS, 8
rec_off:
    .byte 0, 4
.repeat KBD_ROWS, r
    .byte 8 + r * 8
.endrepeat
half_first:
    .byte 0, NREC_A
half_end:
    .byte NREC_A, NREC

.segment "CODE"

reset:
    sei
    cld
    ldx #$40
    stx JOY2                ; no APU frame IRQ
    ldx #$FF
    txs
    inx
    stx PPUCTRL
    stx PPUMASK
    stx DMC_FREQ
    bit PPUSTATUS
@vblank1:
    bit PPUSTATUS
    bpl @vblank1

    txa
@clear:
    sta $0000, x
    sta $0300, x
    sta $0400, x
    sta $0500, x
    sta $0600, x
    sta $0700, x
    inx
    bne @clear

@vblank2:
    bit PPUSTATUS
    bpl @vblank2

    ; palette
    lda #$3F
    sta PPUADDR
    lda #$00
    sta PPUADDR
    ldx #0
@pal:
    lda palette, x
    sta PPUDATA
    inx
    cpx #16
    bne @pal

    ; nametable 0: spaces, then a zero attribute table
    lda #>NT0
    sta PPUADDR
    lda #<NT0
    sta PPUADDR
    lda #' '
    ldy #4
    ldx #0
@fill:
    sta PPUDATA
    inx
    bne @fill
    dey
    bne @fill               ; 1024 bytes of spaces...
    lda #$23
    sta PPUADDR
    lda #$C0
    sta PPUADDR
    lda #0
    ldx #64
@attr:
    sta PPUDATA             ; ...the last 64 of which become the attribute table
    dex
    bne @attr

    jsr draw_labels

    lda #0
    sta PPUSCROLL
    sta PPUSCROLL
    lda #$80                ; NMI on, background from pattern table 0
    sta PPUCTRL
    lda #$0A                ; show background, including the left 8 pixels
    sta PPUMASK

main:
    lda nmi_count
@wait:
    cmp nmi_count
    beq @wait
    jsr read_vaus
    jsr read_keyboard
    jsr format
    lda #1
    sta ready
    jmp main

; ---------------------------------------------------------------- input

read_vaus:
    lda #1                  ; strobe: latch both Vauses (also resets the keyboard to row 0)
    sta JOY1
    lda #0                  ; keyboard disabled while the Vauses shift out
    sta JOY1
    sta fire
    sta fire + 1
    ldx #8
@bit:
    lda JOY1
    tay
    and #$08
    ora fire
    sta fire
    tya
    and #$10
    cmp #$10                ; carry = D4
    rol vaus
    lda JOY2
    tay
    and #$08
    ora fire + 1
    sta fire + 1
    tya
    and #$10
    cmp #$10
    rol vaus + 1
    dex
    bne @bit
    lda vaus
    eor #$FF
    sta vaus
    lda vaus + 1
    eor #$FF
    sta vaus + 1
    rts

; Family BASIC keyboard: $05 resets to row 0 and enables it; then for each row, $04 selects
; column 0 and $06 column 1, and going from column 1 back to 0 steps to the next row.
read_keyboard:
    lda #$05
    sta JOY1
    jsr settle
    ldx #0
@row:
    lda #$04
    sta JOY1
    jsr settle
    lda JOY2
    and #$1E
    sta kbd, x
    inx
    lda #$06
    sta JOY1
    jsr settle
    lda JOY2
    and #$1E
    sta kbd, x
    inx
    cpx #KBD_ROWS * 2
    bne @row
    lda #$00                ; disable the keyboard again
    sta JOY1
    rts

; the keyboard's outputs need a few microseconds after each write
settle:
    nop
    nop
    nop
    nop
    rts

; ---------------------------------------------------------------- screen text

format:
    ldx #0                  ; index into buf
    lda vaus
    ldy fire
    jsr format_vaus
    lda vaus + 1
    ldy fire + 1
    jsr format_vaus
    ldy #0                  ; index into kbd
@kbd:
    lda kbd, y
    jsr format_nibble
    iny
    lda kbd, y
    jsr format_nibble
    iny
    cpy #KBD_ROWS * 2
    bne @kbd
    rts

; A = position, Y = fire bits: writes "hh F" (or "hh -") at buf, x
format_vaus:
    pha
    lsr
    lsr
    lsr
    lsr
    stx tmp
    tax
    lda hex_digits, x
    ldx tmp
    sta buf, x
    pla
    and #$0F
    stx tmp
    tax
    lda hex_digits, x
    ldx tmp
    sta buf + 1, x
    lda #' '
    sta buf + 2, x
    lda #'-'
    cpy #0
    beq @nofire
    lda #'F'
@nofire:
    sta buf + 3, x
    inx
    inx
    inx
    inx
    rts

; A = $4017 & $1E: D1-D4 as four characters at buf, x (0 = held)
format_nibble:
    sta tmp
    lsr tmp                 ; D1 into bit 0
    lda #4
    sta ptr
@key:
    lsr tmp
    lda #'#'
    bcc @held
    lda #'.'
@held:
    sta buf, x
    inx
    dec ptr
    bne @key
    rts

draw_labels:
    lda #<labels
    sta ptr
    lda #>labels
    sta ptr + 1
    ldy #0
@record:
    lda (ptr), y
    cmp #$FF
    beq @done
    sta PPUADDR
    iny
    lda (ptr), y
    sta PPUADDR
    iny
@char:
    lda (ptr), y
    beq @end
    sta PPUDATA
    iny
    bne @char
@end:
    iny
    tya                     ; move ptr past this record so y never wraps
    clc
    adc ptr
    sta ptr
    bcc @next
    inc ptr + 1
@next:
    ldy #0
    jmp @record
@done:
    rts

; ---------------------------------------------------------------- vblank

nmi:
    pha
    txa
    pha
    tya
    pha
    lda ready
    beq @scroll
    bit PPUSTATUS
    ldx half
    lda half_end, x
    sta ptr                 ; the record to stop at (ptr is free in the NMI: draw_labels is done)
    lda half_first, x
    tay                     ; record
@record:
    lda rec_hi, y
    sta PPUADDR
    lda rec_lo, y
    sta PPUADDR
    lda rec_len, y
    sta tmp
    ldx rec_off, y          ; index into buf
@byte:
    lda buf, x
    sta PPUDATA
    inx
    dec tmp
    bne @byte
    iny
    cpy ptr
    bne @record
    lda half
    eor #1
    sta half
    bne @scroll             ; the second half next frame
    lda #0
    sta ready
@scroll:
    lda #0
    sta PPUSCROLL
    sta PPUSCROLL
    lda #$80
    sta PPUCTRL
    inc nmi_count
    pla
    tay
    pla
    tax
    pla
irq:
    rti

.segment "VECTORS"
    .word nmi, reset, irq

.segment "CHARS"
    .incbin "font.chr"
