; Enkidu startup: the iNES header, MMC3 and PPU setup, then the C runtime and main().

        .export     __STARTUP__ : absolute = 1
        .export     _exit
        .import     nmi, irq
        .import     __CSTACK_START__, __CSTACK_SIZE__
        .import     zerobss, copydata
        .import     push0, _main
        .include    "zeropage.inc"
        .include    "nes.inc"

        .segment "HEADER"
        .byte   "NES", $1A
        ; TNROM: 128 KB PRG-ROM, 8 KB CHR-ROM, 8 KB battery-backed PRG-RAM
        .byte   8               ; 128 KB PRG-ROM
        .byte   1               ; 8 KB CHR-ROM
        ; mapper 4 (MMC3), battery-backed PRG-RAM: emulators then expose it as save RAM, the
        ; path the web page uses to read the editor buffer
        .byte   $42
        .byte   $00
        .byte   1               ; 8 KB PRG-RAM
        .res    7, 0

        .segment "RODATA"
; lets a web page or tool recognize the ROM, like the 7800 cart's KEYPORTARI string
signature:
        .byte   "ENKIDU TIAMAT", 0

; background palette 0 is the editor text, 1 the status bar; sprite palette 0 the editor
; cursor, 1.. the playback cursors (one per channel)
palette:
        .byte   $0F, $30, $10, $00      ; black, white
        .byte   $0F, $28, $10, $00      ; gold
        .byte   $0F, $30, $10, $00
        .byte   $0F, $30, $10, $00
        .byte   $0F, $16, $16, $16      ; maroon-red
        .byte   $0F, $28, $28, $28      ; yellow
        .byte   $0F, $21, $21, $21      ; light blue
        .byte   $0F, $2A, $2A, $2A      ; green

        .segment "STARTUP"
start:
        sei
        cld
        ldx     #$40
        stx     JOY2                    ; no APU frame IRQ
        ldx     #$FF
        txs
        inx
        stx     PPUCTRL                 ; no NMI
        stx     PPUMASK                 ; rendering off
        stx     DMC_FREQ                ; no DMC IRQ
        stx     APU_STATUS              ; silence every channel

        ; MMC3: PRG mode 0, CHR mode 0. Banks 12 and 13 at $8000/$A000 (14 and 15 are fixed at
        ; $C000/$E000), so the code's 32 KB is linear; CHR 0-7 in order, so the font is pattern
        ; table 0
        ldy     #0
@banks:
        sty     MMC3_BANK_SELECT
        lda     mmc3_banks, y
        sta     MMC3_BANK_DATA
        iny
        cpy     #8
        bne     @banks
        lda     #0
        sta     MMC3_MIRRORING          ; vertical: only nametable 0 is used
        sta     MMC3_IRQ_DISABLE
        lda     #$80
        sta     MMC3_PRG_RAM            ; PRG-RAM enabled and writable

        bit     PPUSTATUS
@vblank1:
        bit     PPUSTATUS
        bpl     @vblank1

        ; clear internal RAM, sprites hidden (Y = $FF)
        lda     #0
        ldx     #0
@clear:
        sta     $0000, x
        sta     $0100, x
        sta     $0300, x
        sta     $0400, x
        sta     $0500, x
        sta     $0600, x
        sta     $0700, x
        inx
        bne     @clear
        lda     #$FF
@oam:
        sta     $0200, x
        inx
        bne     @oam

@vblank2:
        bit     PPUSTATUS
        bpl     @vblank2

        ; palette
        lda     #$3F
        sta     PPUADDR
        lda     #$00
        sta     PPUADDR
        ldx     #0
@pal:
        lda     palette, x
        sta     PPUDATA
        inx
        cpx     #32
        bne     @pal

        ; nametable 0: spaces...
        lda     #>NT0
        sta     PPUADDR
        lda     #<NT0
        sta     PPUADDR
        lda     #' '
        ldy     #4
        ldx     #$40                    ; 4 x 256 - $40 = $3C0 bytes
@fill:
        sta     PPUDATA
        inx
        bne     @fill
        dey
        bne     @fill
        ; ...then the attribute table: palette 1 for the status rows, 0 elsewhere
        ldx     #0
@attr:
        lda     #0
        cpx     #STATUS_ATTR_ROW * 8
        bcc     @attr_set
        cpx     #STATUS_ATTR_ROW * 8 + 8
        bcs     @attr_set
        lda     #STATUS_ATTR
@attr_set:
        sta     PPUDATA
        inx
        cpx     #64
        bne     @attr

        ; C runtime: parameter stack at the top of PRG-RAM
        lda     #<(__CSTACK_START__ + __CSTACK_SIZE__)
        sta     c_sp
        lda     #>(__CSTACK_START__ + __CSTACK_SIZE__)
        sta     c_sp+1
        jsr     copydata
        jsr     zerobss

        ; display on: NMI at vblank, background and sprites from pattern table 0
        bit     PPUSTATUS
        lda     #0
        sta     PPUSCROLL
        sta     PPUSCROLL
        lda     #PPUCTRL_NMI
        sta     PPUCTRL
        lda     #PPUMASK_SHOW
        sta     PPUMASK

        jsr     push0                   ; argc
        jsr     push0                   ; argv
        ldy     #4
        jsr     _main
_exit:
        jmp     start

mmc3_banks:
        .byte   0, 2, 4, 5, 6, 7        ; R0-R5: CHR, 2 KB, 2 KB, then 1 KB each
        .byte   PRG_BANK_8000, PRG_BANK_A000    ; R6-R7: PRG at $8000, $A000

        .segment "VECTORS"
        .word   nmi
        .word   start
        .word   irq

        .segment "CHARS"
        .incbin "font.chr"
