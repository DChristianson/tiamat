; Enkidu vblank handler and joypad reader.
;
; The NMI copies the sprite page to OAM, then, if the main loop has staged rows
; (vram_ready), copies VRAM_SLOTS rows of 32 tiles to the nametable. The row copy is
; unrolled: about 8 cycles a tile, ~1100 cycles for 4 rows, plus 513 for the sprite
; DMA, inside NTSC's ~2270-cycle vblank.

        .export     nmi, irq
        .export     _vram_buf, _vram_addr_hi, _vram_addr_lo, _vram_ready, _nmi_count
        .import     _global_inputs
        .export     _oam, _vaus, _read_controllers, _read_vaus, _detect_region, _bank_peek
        .include    "nes.inc"

        .zeropage
_nmi_count:     .res 1
_vram_ready:    .res 1
pad_bits:       .res 1
pad_last:       .res 1
vaus_bits:      .res 2
vaus_last:      .res 2
_vaus:          .res 2
vaus_mask:      .res 1
vaus_tmp:       .res 1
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

; uint8_t read_controllers(void): the joypad, A B Select Start Up Down Left Right in bits 7..0,
; and the position of an Arkanoid Vaus on each NES port in vaus[0] and vaus[1].
; - Joypad: D0 is the NES joypad, D1 a Famicom expansion-port joypad; either counts.
; - Vaus: 8 bits from D4 of $4016 (port 1) and $4017 (port 2), MSB first and inverted; vaus[]
;   holds them inverted back, about $62..$F2. A port without a Vaus reads D4 = 0, so $FF. Its
;   fire button (D3) is not read.
; The strobe write leaves $4016 bit 2 clear, so a Family BASIC keyboard stays off $4017 while
; port 2 shifts out (kbd_scan.s also leaves it disabled). A DMC sample fetch during a read can
; clock a port an extra time and lose a bit, so it reads until two reads agree, at most
; READ_TRIES times (a Vaus between two positions may not settle), keeping the last read.
READ_TRIES = 8

.proc _read_controllers
        ldy     #READ_TRIES
        jsr     read_once
@again:
        lda     pad_bits
        sta     pad_last
        lda     vaus_bits
        sta     vaus_last
        lda     vaus_bits + 1
        sta     vaus_last + 1
        dey
        beq     @done
        jsr     read_once
        lda     pad_bits
        cmp     pad_last
        bne     @again
        lda     vaus_bits
        cmp     vaus_last
        bne     @again
        lda     vaus_bits + 1
        cmp     vaus_last + 1
        bne     @again
@done:
        lda     vaus_bits
        eor     #$FF
        sta     _vaus
        lda     vaus_bits + 1
        eor     #$FF
        sta     _vaus + 1
        lda     pad_bits
        ldx     #0
        rts
read_once:                              ; A, X; keeps Y
        lda     #1
        sta     JOY1
        sta     pad_bits                ; the 1 shifts out after 8 bits
        lsr     a
        sta     JOY1
@bit:
        lda     JOY1
        tax
        and     #$10
        cmp     #$10                    ; carry = D4: Vaus 1
        rol     vaus_bits
        lda     JOY2
        and     #$10
        cmp     #$10                    ; Vaus 2
        rol     vaus_bits + 1
        txa
        and     #$03
        cmp     #1                      ; carry = D0 or D1: the joypad
        rol     pad_bits
        bcc     @bit
        rts
.endproc

; uint8_t read_vaus(void): sets global_inputs[i] from the Vaus on NES port i+1, if it has one,
; and returns the d-pad bits those paddles no longer take: PAD_LEFT | PAD_RIGHT for port 1,
; PAD_UP | PAD_DOWN for port 2. Call it after read_controllers. The position, about
; VAUS_MIN..VAUS_MIN + VAUS_SPAN - 1, is scaled to 0..31 by x/4 - x/32 (x = position - VAUS_MIN,
; about x * 7/32, every value reached). A move of less than VAUS_DEADBAND (a paddle step is about
; 4.5) is ignored, so a knob jittering between two readings doesn't flicker the paddle.
VAUS_MIN      = $62
VAUS_SPAN     = 144
VAUS_DEADBAND = 3

.proc _read_vaus
        lda     #0
        sta     vaus_mask
        ldx     #1
@port:
        lda     _vaus,x
        beq     @none                   ; no Vaus reads 0 ...
        cmp     #$FF                    ; ... or $FF, an empty port or a joypad
        beq     @none
        sec
        sbc     vaus_held,x
        bcs     @abs
        eor     #$FF                    ; carry clear: -A
        adc     #1
@abs:
        cmp     #VAUS_DEADBAND
        bcc     @mark
        lda     _vaus,x
        sta     vaus_held,x
        sec
        sbc     #VAUS_MIN
        bcs     @clamp
        lda     #0
@clamp:
        cmp     #VAUS_SPAN
        bcc     @scale
        lda     #VAUS_SPAN - 1
@scale:
        tay
        lsr     a
        lsr     a
        lsr     a
        lsr     a
        lsr     a
        sta     vaus_tmp
        tya
        lsr     a
        lsr     a
        sec
        sbc     vaus_tmp
        sta     _global_inputs,x
@mark:
        lda     vaus_mask
        ora     dpad_bits,x
        sta     vaus_mask
@none:
        dex
        bpl     @port
        lda     vaus_mask
        ldx     #0
        rts
dpad_bits:
        .byte   $03, $0C                ; PAD_LEFT | PAD_RIGHT, PAD_UP | PAD_DOWN (screen.h)
.endproc

        .bss
vaus_held:      .res 2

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
