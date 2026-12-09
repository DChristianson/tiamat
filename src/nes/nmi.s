; Enkidu vblank handler and joypad reader.
;
; The NMI copies the sprite page to OAM, then, if the main loop has staged rows
; (vram_ready), copies VRAM_SLOTS rows of 32 tiles to the nametable. The row copy is
; unrolled: about 8 cycles a tile, ~1100 cycles for 4 rows, plus 513 for the sprite
; DMA, inside NTSC's ~2270-cycle vblank.

        .export     nmi, irq
        .export     _vram_buf, _vram_addr_hi, _vram_addr_lo, _vram_ready, _nmi_count
        .export     _oam, _read_joypad
        .include    "nes.inc"

        .zeropage
_nmi_count:     .res 1
_vram_ready:    .res 1
pad_bits:       .res 1

        .segment "OAM"
_oam:           .res 256

        .segment "NMIBUF"
_vram_buf:      .res VRAM_SLOTS * VRAM_SLOT_COLS
_vram_addr_hi:  .res VRAM_SLOTS
_vram_addr_lo:  .res VRAM_SLOTS

        .code

nmi:
        pha
        txa
        pha
        tya
        pha

        lda     #0
        sta     OAMADDR
        lda     #>_oam
        sta     OAMDMA

        lda     _vram_ready
        bne     @copy
        jmp     @scroll                 ; the copy is too long for a branch
@copy:
        bit     PPUSTATUS
.repeat VRAM_SLOTS, s
        lda     _vram_addr_hi + s
        sta     PPUADDR
        lda     _vram_addr_lo + s
        sta     PPUADDR
  .repeat VRAM_SLOT_COLS, i
        lda     _vram_buf + s * VRAM_SLOT_COLS + i
        sta     PPUDATA
  .endrepeat
.endrepeat
        lda     #0
        sta     _vram_ready

@scroll:
        lda     #0
        sta     PPUSCROLL
        sta     PPUSCROLL
        lda     #PPUCTRL_NMI
        sta     PPUCTRL
        inc     _nmi_count

        pla
        tay
        pla
        tax
        pla
irq:
        rti

; uint8_t read_joypad(void): A B Select Start Up Down Left Right in bits 7..0.
; D0 is the NES joypad, D1 a Famicom expansion-port joypad; either counts.
; (Nothing plays DMC samples yet, so a single read is safe.)
.proc _read_joypad
        lda     #1
        sta     JOY1
        sta     pad_bits                ; the 1 shifts out after 8 bits
        lsr     a
        sta     JOY1
@bit:
        lda     JOY1
        and     #$03
        cmp     #1                      ; carry = D0 or D1
        rol     pad_bits
        bcc     @bit
        lda     pad_bits
        ldx     #0
        rts
.endproc
