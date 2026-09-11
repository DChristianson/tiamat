        .include "atari7800.inc"

        .constructor    initrepl
        .export         _zones
        .export         _dll
        .export         _repl_storage
        .export         _progRAM0
        .export         _progRAM1
        .export         _refresh_source_display
        .import         _cursor_row
        .import         _cursor_col
        .import         _repl_font
        .import         _set_palette


TERMINAL_BUFFER_ROWS = 23
STATUS_ROW = TERMINAL_BUFFER_ROWS
TERMINAL_BUFFER_COLS = 40
MAX_PROGRAM_SIZE = 256

      .zeropage
_zone_addr:
_zone_addr_lo:
	.byte 0    
_zone_addr_hi:
	.byte 0  

        .segment "TIAMAT"

_repl_storage:
        .res TERMINAL_BUFFER_ROWS * TERMINAL_BUFFER_COLS
_status_row:
        .res TERMINAL_BUFFER_COLS
_progRAM0:
        .res MAX_PROGRAM_SIZE
_progRAM1:
        .res MAX_PROGRAM_SIZE

.macro DLLentry offset, addr
        .byte   offset
        .byte   >addr
        .byte   <addr
.endmacro

.macro NullHeader offset, zero
        .byte   offset
        .byte   zero
.endmacro

.macro Header addr, palwidth, hpos
        .byte   <addr
        .byte   palwidth
        .byte   >addr
        .byte   hpos
.endmacro

.macro XHeader addr, flags, palwidth, hpos
        .byte   <addr
        .byte   flags
        .byte   >addr
        .byte   palwidth
        .byte   hpos
.endmacro

.macro TextZone row
        ; Text
        .byte   <(_repl_storage + row * TERMINAL_BUFFER_COLS)
        .byte   $60
        .byte   >(_repl_storage + row * TERMINAL_BUFFER_COLS)
        .byte   12
        .byte   0
        ; Text
        .byte   <(_repl_storage + row * TERMINAL_BUFFER_COLS + TERMINAL_BUFFER_COLS / 2)
        .byte   $60
        .byte   >(_repl_storage + row * TERMINAL_BUFFER_COLS + TERMINAL_BUFFER_COLS / 2)
        .byte   12
        .byte   (4 * TERMINAL_BUFFER_COLS / 2)
        ; Cursor
        .byte   <(_repl_font + 255)
        .byte   0
        .byte   >(_repl_font + 255)
        .byte   row * 4 ;hpos
.endmacro

DLL_HEADER_INTERRUPT = $80
DLL_HEADER_LINES_16 = 15
DLL_HEADER_LINES_10 = 9
DLL_HEADER_LINES_8  = 7
DLL_HEADER_LINES_4  = 3

        .data


_zones:
zone0:  TextZone 0
nh:     NullHeader 0, 0
zone1:  TextZone 1
        NullHeader 0, 0
zone2:  TextZone 2
        NullHeader 0, 0
zone3:  TextZone 3
        NullHeader 0, 0
zone4:  TextZone 4
        NullHeader 0, 0
zone5:  TextZone 5
        NullHeader 0, 0
zone6:  TextZone 6
        NullHeader 0, 0
zone7:  TextZone 7
        NullHeader 0, 0
zone8:  TextZone 8
        NullHeader 0, 0
zone9:  TextZone 9
        NullHeader 0, 0
zone10: TextZone 10
        NullHeader 0, 0
zone11: TextZone 11
        NullHeader 0, 0
zone12: TextZone 12
        NullHeader 0, 0
zone13: TextZone 13
        NullHeader 0, 0
zone14: TextZone 14
        NullHeader 0, 0
zone15: TextZone 15
        NullHeader 0, 0
zone16: TextZone 16
        NullHeader 0, 0
zone17: TextZone 17
        NullHeader 0, 0
zone18: TextZone 18
        NullHeader 0, 0
zone19: TextZone 19
        NullHeader 0, 0
zone20: TextZone 20
        NullHeader 0, 0
zone21: TextZone 21
        NullHeader 0, 0
zone22: TextZone 22
        NullHeader 0, 0
zone23: TextZone 23
        NullHeader 0, 0
zone24: TextZone 24
        NullHeader 0, 0
; zone25: TextZone 25
;         NullHeader 0, 0
; zone26: TextZone 26
;         NullHeader 0, 0
; zone27: TextZone 27
;         NullHeader 0, 0

_dll:
Topscanlines:                           ; 9 lines
        DLLentry $80 + 8, nh

Displaylines:
        DLLentry $80 + DLL_HEADER_LINES_8, zone0 
        DLLentry $80 + DLL_HEADER_LINES_8, zone1
        DLLentry $80 + DLL_HEADER_LINES_8, zone2
        DLLentry $80 + DLL_HEADER_LINES_8, zone3
        DLLentry $80 + DLL_HEADER_LINES_8, zone4
        DLLentry $80 + DLL_HEADER_LINES_8, zone5
        DLLentry $80 + DLL_HEADER_LINES_8, zone6
        DLLentry $80 + DLL_HEADER_LINES_8, zone7
        DLLentry $80 + DLL_HEADER_LINES_8, zone8
        DLLentry $80 + DLL_HEADER_LINES_8, zone9
        DLLentry $80 + DLL_HEADER_LINES_8, zone10
        DLLentry $80 + DLL_HEADER_LINES_8, zone11
        DLLentry $80 + DLL_HEADER_LINES_8, zone12
        DLLentry $80 + DLL_HEADER_LINES_8, zone13
        DLLentry $80 + DLL_HEADER_LINES_8, zone14
        DLLentry $80 + DLL_HEADER_LINES_8, zone15
        DLLentry $80 + DLL_HEADER_LINES_8, zone16
        DLLentry $80 + DLL_HEADER_LINES_8, zone17
        DLLentry $80 + DLL_HEADER_LINES_8, zone18
        DLLentry $80 + DLL_HEADER_LINES_8, zone19
        DLLentry $80 + DLL_HEADER_LINES_8, zone20
        DLLentry $80 + DLL_HEADER_LINES_8, zone21
        DLLentry $80 + DLL_HEADER_LINES_8, zone22
        DLLentry $80 + DLL_HEADER_LINES_8, zone23
;        DLLentry DLL_HEADER_LINES_8, zone24
        ; DLLentry DLL_HEADER_LINES_8, zone25
        ; DLLentry DLL_HEADER_LINES_8, zone26
        ; DLLentry DLL_HEADER_LINES_8, zone27

Bottomscanlines:
        DLLentry $80 + 15, nh 
        DLLentry $80 + 9, nh
        DLLentry $80 + 15, nh
        DLLentry $80 + 8, nh

        .rodata

TEXT_ZONE_ADDRESS_A_OFFSET_LO = 0
TEXT_ZONE_ADDRESS_A_OFFSET_HI = 2
TEXT_ZONE_ADDRESS_B_OFFSET_LO = 5
TEXT_ZONE_ADDRESS_B_OFFSET_HI = 7
CURSOR_DLL_WIDTH_OFFSET = 11
CURSOR_DLL_HPOS_OFFSET = 13


_zones_lo:
        .byte <zone0
        .byte <zone1
        .byte <zone2
        .byte <zone3
        .byte <zone4
        .byte <zone5
        .byte <zone6
        .byte <zone7
        .byte <zone8
        .byte <zone9
        .byte <zone10
        .byte <zone11
        .byte <zone12
        .byte <zone13
        .byte <zone14
        .byte <zone15
        .byte <zone16
        .byte <zone17
        .byte <zone18
        .byte <zone19
        .byte <zone20
        .byte <zone21
        .byte <zone22
        .byte <zone23

_zones_hi:
        .byte >zone0
        .byte >zone1
        .byte >zone2
        .byte >zone3
        .byte >zone4
        .byte >zone5
        .byte >zone6
        .byte >zone7
        .byte >zone8
        .byte >zone9
        .byte >zone10
        .byte >zone11
        .byte >zone12
        .byte >zone13
        .byte >zone14
        .byte >zone15
        .byte >zone16
        .byte >zone17
        .byte >zone18
        .byte >zone19
        .byte >zone20
        .byte >zone21
        .byte >zone22
        .byte >zone23

_escape_prompt:
        .asciiz "(U)pdate (P)lay (L)ibrary (I)ns (D)el"

        .proc _refresh_source_display

; update cursor
        ldy #CURSOR_DLL_WIDTH_OFFSET
        lda #0
        sta (_zone_addr),y
        ldx _cursor_row
        lda _zones_lo,x
        sta _zone_addr_lo
        lda _zones_hi,x
        sta _zone_addr_hi
        lda #31
        sta (_zone_addr),y
        lda _cursor_col
        asl
        asl
        ldy #CURSOR_DLL_HPOS_OFFSET
        sta (_zone_addr),y
; update status bar
        lda #<_status_row
        sta zone23 + TEXT_ZONE_ADDRESS_A_OFFSET_LO
        lda #>_status_row
        sta zone23 + TEXT_ZONE_ADDRESS_A_OFFSET_HI
        lda #<(_status_row + TERMINAL_BUFFER_COLS / 2)
        sta zone23 + TEXT_ZONE_ADDRESS_B_OFFSET_LO
        lda #>(_status_row + TERMINAL_BUFFER_COLS / 2)
        sta zone23 + TEXT_ZONE_ADDRESS_B_OFFSET_HI
        rts

        .endproc
        
        .segment "ONCE"

CTRL_MODE160    .set    0
CTRL_MODEAC     .set    3
CTRL_KANGOFF    .set    0
CTRL_BCBLACK    .set    0
CTRL_CHAR1B     .set    0
CTRL_CHAR2B     .set    $10
CTRL_DMAON      .set    $40
CTRL_CKOFF      .set    0

        .proc initrepl

        lda #>_dll    ;DLL at $1800 ; BUGBUG: use constant
        sta DPPH
        lda #<_dll
        sta DPPL

        lda #0
        jsr _set_palette

        lda #<zone0
        sta _zone_addr_lo
        lda #>zone0
        sta _zone_addr_hi
        
        lda #$40  ;Enable DMA, single byte characters
        sta CTRL
        lda #$00  ;Setup ports to read mode
        sta CTLSWA
        sta CTLSWB
        lda #>_repl_font
        sta CHBASE
        rts
        
        .endproc