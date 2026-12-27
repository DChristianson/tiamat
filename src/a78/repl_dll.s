        .include "atari7800.inc"
        .include "zeropage.inc"

; must match Cursor in repl.h
.struct Cursor
    row .byte
    col .byte
.endstruct

        .export         initrepl
        .export         _zones
        .export         _dll
        .export         _repl_storage
        .export         _repl_index
        .export         _progRAM0
        .export         _progRAM1
        .export         _refresh_source_display
        .export         _status_row
        .export         _display_lines := Displaylines
        .import         _viewport_top_row
        .import         _viewport_bottom_row
        .import         _repl_cursor                ; Cursor
        .import         _channel_playback_cursor    ; Cursor[MAX_CHANNELS]
        .import         _editor_mode
        .import         _editor_command
        .import         _repl_font
        .import         _set_palette


; buffer sizes are defined on the command line from config.mk
.ifndef REPL_BUFFER_COLS
        .error "REPL_BUFFER_COLS not defined, see config.mk"
.endif
.ifndef REPL_BUFFER_ROWS
        .error "REPL_BUFFER_ROWS not defined, see config.mk"
.endif
.ifndef REPL_VIEWPORT_ROWS
        .error "REPL_VIEWPORT_ROWS not defined, see config.mk"
.endif
.ifndef MAX_PROGRAM_SIZE
        .error "MAX_PROGRAM_SIZE not defined, see config.mk"
.endif

      .zeropage

_cursor_zone_addr: ; variable used to remember cursor zone location
        .word 0

_playback_cursor_0_zone_addr:
        .word 0

_playback_cursor_1_zone_addr:
        .word 0

        .segment "REPL"
_repl_storage:
        .res REPL_BUFFER_ROWS * REPL_BUFFER_COLS

        .segment "STATUS"
_status_row:
        .res REPL_BUFFER_COLS

        .segment "TIAMAT"
_repl_index: ; SOURCE_INDEX_SIZE in platform.h, each row padded to whole bytes
        .res REPL_BUFFER_ROWS * ((REPL_BUFFER_COLS + 7) / 8)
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
        .byte   <(_repl_storage + row * REPL_BUFFER_COLS)
        .byte   $60
        .byte   >(_repl_storage + row * REPL_BUFFER_COLS)
        .byte   12
        .byte   0
        ; Text
        .byte   <(_repl_storage + row * REPL_BUFFER_COLS + REPL_BUFFER_COLS / 2)
        .byte   $60
        .byte   >(_repl_storage + row * REPL_BUFFER_COLS + REPL_BUFFER_COLS / 2)
        .byte   12
        .byte   (4 * REPL_BUFFER_COLS / 2)
        ; Cursor
        .byte   <(_repl_font)
        .byte   63
        .byte   >(_repl_font)
        .byte   (REPL_BUFFER_COLS << 2) ;hpos
        ; Cursor
        .byte   <(_repl_font)
        .byte   95
        .byte   >(_repl_font)
        .byte   (REPL_BUFFER_COLS << 2) ;hpos
        ; Cursor
        .byte   <(_repl_font)
        .byte   31
        .byte   >(_repl_font)
        .byte   (REPL_BUFFER_COLS << 2) ;hpos
.endmacro

.macro EmitCursor addr, row, col, offset
        ; push prior row's cursor offscreen
        ldy #offset+3
        lda #(REPL_BUFFER_COLS << 2)
        sta (addr),y
        ; set new row/col
        ldx row
        lda _zones_lo,x
        sta addr
        lda _zones_hi,x
        sta addr+1
        ldy #TEXT_ZONE_ADDRESS_A_OFFSET_LO
        lda (addr),y
        clc 
        adc col
        sta ptr1 
        ldy #TEXT_ZONE_ADDRESS_A_OFFSET_HI
        lda (addr),y
        adc #0
        sta ptr1+1
        ldy #0
        lda (ptr1),y
        eor #$80
        ldy #offset
        sta (addr),y
        ; ldy #offset+2
        ; lda #>(_repl_font+char)
        ; sta (addr),y
        lda col
        asl
        asl
        ldy #offset+3
        sta (addr),y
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
zoneStatus:
        ; Text
        .byte   <(_status_row)
        .byte   $60
        .byte   >(_status_row)
        .byte   12
        .byte   0
        ; Text
        .byte   <(_status_row + REPL_BUFFER_COLS / 2)
        .byte   $60
        .byte   >(_status_row + REPL_BUFFER_COLS / 2)
        .byte   12
        .byte   (4 * REPL_BUFFER_COLS / 2)
        NullHeader 0, 0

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
; next line is status line
        DLLentry $80 + DLL_HEADER_LINES_8, zoneStatus

Bottomscanlines:
        DLLentry $80 + 15, nh 
        DLLentry $80 + 9, nh
        DLLentry $80 + 15, nh
        DLLentry $80 + 8, nh

        .rodata

_status_template:
        .asciiz "TIAMAT 0.1"

; a full status line of text, padded with spaces to REPL_BUFFER_COLS
.macro StatusText text
        .assert .strlen(text) <= REPL_BUFFER_COLS, error, "status text longer than a line"
        .byte   text
        .res    REPL_BUFFER_COLS - .strlen(text), ' '
.endmacro

_help_template:
        StatusText "(U)pdate (P)lay/(P)ause (I)ns/Over (D)el"
_delete_template:
        StatusText "Delete line? Press any key to confirm"
_load_template:
        StatusText "Load example: press 0-9"

; editor mode flags, see repl.h
MF_ESCAPE = $80
MF_LOAD   = $08

; Status line pages, most specific first. The first entry whose mode flag is set in
; editor_mode and whose command matches editor_command (0 matches any) is shown;
; the final entry (mode flag 0) is the live status row.
.macro StatusPage mode, command, text
        .byte   mode
        .byte   command
        .addr   text
.endmacro
STATUS_PAGE_SIZE = 4

_status_pages:
        StatusPage MF_ESCAPE, 'd', _delete_template
        StatusPage MF_LOAD,   0,   _load_template
        StatusPage MF_ESCAPE, 0,   _help_template
        StatusPage 0,         0,   _status_row

TEXT_ZONE_ADDRESS_A_OFFSET_LO = 0
TEXT_ZONE_ADDRESS_A_OFFSET_HI = 2
TEXT_ZONE_ADDRESS_B_OFFSET_LO = 5
TEXT_ZONE_ADDRESS_B_OFFSET_HI = 7

PLAYBACK_CURSOR_0_DLL_WIDTH_OFFSET = 10
PLAYBACK_CURSOR_1_DLL_WIDTH_OFFSET = 14
CURSOR_DLL_WIDTH_OFFSET = 18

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

        .proc _refresh_source_display

; update viewport
        ldx _viewport_bottom_row
        ldy #(REPL_VIEWPORT_ROWS * 3 - 1)
_update_viewport_loop:
        lda _zones_lo,x
        sta Displaylines,y
        dey
        lda _zones_hi,x
        sta Displaylines,y
        dey
        dex 
        dey
        bpl _update_viewport_loop

; update cursors
        EmitCursor _cursor_zone_addr, _repl_cursor + Cursor::row, _repl_cursor + Cursor::col, CURSOR_DLL_WIDTH_OFFSET
        EmitCursor _playback_cursor_0_zone_addr, _channel_playback_cursor + 0 * .sizeof(Cursor) + Cursor::row, _channel_playback_cursor + 0 * .sizeof(Cursor) + Cursor::col, PLAYBACK_CURSOR_0_DLL_WIDTH_OFFSET
        EmitCursor _playback_cursor_1_zone_addr, _channel_playback_cursor + 1 * .sizeof(Cursor) + Cursor::row, _channel_playback_cursor + 1 * .sizeof(Cursor) + Cursor::col, PLAYBACK_CURSOR_1_DLL_WIDTH_OFFSET

; update status bar: find the page for the current editor mode and command
        ldx #0
_status_page_loop:
        lda _status_pages,x             ; mode flag, 0 ends the table
        beq _status_page_found
        and _editor_mode
        beq _status_page_next
        lda _status_pages+1,x           ; command, 0 matches any
        beq _status_page_found
        cmp _editor_command
        beq _status_page_found
_status_page_next:
        txa
        clc
        adc #STATUS_PAGE_SIZE
        tax
        bne _status_page_loop           ; always taken, the table is short
_status_page_found:
        lda _status_pages+2,x           ; left half
        sta zoneStatus + TEXT_ZONE_ADDRESS_A_OFFSET_LO
        clc
        adc #(REPL_BUFFER_COLS / 2)     ; right half, carry into the high byte
        sta zoneStatus + TEXT_ZONE_ADDRESS_B_OFFSET_LO
        lda _status_pages+3,x
        sta zoneStatus + TEXT_ZONE_ADDRESS_A_OFFSET_HI
        adc #0
        sta zoneStatus + TEXT_ZONE_ADDRESS_B_OFFSET_HI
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

PLAYBACK_CURSOR_COLOR_CH0 = $1c ; yellow
PLAYBACK_CURSOR_COLOR_CH1 = $9c ; light blue

        .proc initrepl

        lda #>_dll    ;DLL at $1800 ; BUGBUG: use constant
        sta DPPH
        lda #<_dll
        sta DPPL

        lda #0
        jsr _set_palette

        ; playback cursor colors, one palette per channel
        lda #PLAYBACK_CURSOR_COLOR_CH0
        sta P1C2
        lda #PLAYBACK_CURSOR_COLOR_CH1
        sta P2C2

        lda #<zone0
        sta _cursor_zone_addr
        sta _playback_cursor_0_zone_addr
        sta _playback_cursor_1_zone_addr
        lda #>zone0
        sta _cursor_zone_addr+1
        sta _playback_cursor_0_zone_addr+1
        sta _playback_cursor_1_zone_addr+1
        
        lda #$47  ;Enable DMA, single byte characters, kangaroo mode
        sta CTRL
        lda #$00  ;Setup ports to read mode
        sta CTLSWA
        sta CTLSWB
        lda #>_repl_font
        sta CHBASE

        ldx #255
_status_row_init_loop:
        inx 
        lda _status_template,x
        sta _status_row,x
        bne _status_row_init_loop

        rts
        
        .endproc