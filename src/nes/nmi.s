; Enkidu vblank handler and joypad reader.
;
; The NMI copies the sprite page to OAM, then, if the main loop has staged rows
; (vram_ready), copies VRAM_SLOTS rows of 32 tiles to the nametable. The row copy is
; unrolled: about 8 cycles a tile, ~1100 cycles for 4 rows, plus 513 for the sprite
; DMA, inside NTSC's ~2270-cycle vblank.

        .export     nmi, irq
        .export     _vram_buf, _vram_addr_hi, _vram_addr_lo, _vram_ready, _nmi_count
        .export     _oam, _read_joypad, _detect_region, _bank_peek
        .include    "nes.inc"

        .zeropage
_nmi_count:     .res 1
_vram_ready:    .res 1
pad_bits:       .res 1
pad_last:       .res 1
peek_ptr:       .res 2
loop_count:     .res 2

        .segment "OAM"
_oam:           .res 256

        .segment "NMIBUF"
_vram_buf:      .res VRAM_SLOTS * VRAM_SLOT_COLS
_vram_addr_hi:  .res VRAM_SLOTS
_vram_addr_lo:  .res VRAM_SLOTS

; The NMI and bank_peek must not be in $8000-$9FFF, which bank_peek switches out (mmc3.cfg)
        .segment "HICODE"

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

; uint8_t __fastcall__ bank_peek(const void *addr): the byte at addr ($8000-$9FFF) in the
; example bank. Maps it at $8000, reads, and maps the code's bank back.
.proc _bank_peek
        sta     peek_ptr
        stx     peek_ptr + 1
        lda     #6                      ; R6: the $8000 bank
        sta     MMC3_BANK_SELECT
        lda     #EXAMPLES_BANK
        sta     MMC3_BANK_DATA
        ldy     #0
        lda     (peek_ptr), y
        tay
        lda     #6
        sta     MMC3_BANK_SELECT
        lda     #PRG_BANK_8000
        sta     MMC3_BANK_DATA
        tya
        ldx     #0
        rts
.endproc
.assert nmi >= $A000, lderror, "the NMI must not be in the bank bank_peek switches out"
.assert _bank_peek >= $A000, lderror, "bank_peek must not be in the bank it switches out"

; uint8_t read_joypad(void): A B Select Start Up Down Left Right in bits 7..0.
; D0 is the NES joypad, D1 a Famicom expansion-port joypad; either counts. A DMC sample fetch
; during a read can clock the joypad an extra time and lose a bit, so it reads until two reads
; agree.
.proc _read_joypad
        jsr     read_once
@again:
        sta     pad_last
        jsr     read_once
        cmp     pad_last
        bne     @again
        ldx     #0
        rts
read_once:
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
        rts
.endproc

; uint8_t detect_region(void): REGION_NTSC, REGION_PAL or REGION_DENDY (screen.h), by counting
; 14-cycle loops through one frame. A frame is 29780 CPU cycles on NTSC, 33247 on PAL and 35464
; on Dendy: about 2127, 2375 and 2533 loops, less ~40 for the NMI (the sprite copy; nothing may
; be staged for it). Call it with the NMI on.
REGION_NTSC  = 0
REGION_PAL   = 1
REGION_DENDY = 2
PAL_LOOPS    = 2250
DENDY_LOOPS  = 2450

        .segment "STARTUP"
.proc _detect_region
        lda     #0
        sta     loop_count
        sta     loop_count + 1
        lda     _nmi_count
@sync:
        cmp     _nmi_count
        beq     @sync
        lda     _nmi_count
loop:
        inc     loop_count              ; 5
        bne     @same                   ; 3
        inc     loop_count + 1
@same:
        cmp     _nmi_count              ; 3
        beq     loop                    ; 3
loop_end:
        ldx     #0
        lda     loop_count + 1
        cmp     #>PAL_LOOPS
        bne     @pal_hi
        lda     loop_count
        cmp     #<PAL_LOOPS
@pal_hi:
        bcs     @not_ntsc
        lda     #REGION_NTSC
        rts
@not_ntsc:
        lda     loop_count + 1
        cmp     #>DENDY_LOOPS
        bne     @dendy_hi
        lda     loop_count
        cmp     #<DENDY_LOOPS
@dendy_hi:
        bcs     @dendy
        lda     #REGION_PAL
        rts
@dendy:
        lda     #REGION_DENDY
        rts
.endproc
; a branch into another page takes a cycle more, which would throw the count off
.assert >_detect_region::loop = >_detect_region::loop_end, lderror, "detect_region's loop crosses a page"
