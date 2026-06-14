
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


TERMINAL_BUFFER_ROWS = 24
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
_repl_last_row = (_repl_storage + (TERMINAL_BUFFER_ROWS -1) * TERMINAL_BUFFER_COLS)
_status_row:
        .res TERMINAL_BUFFER_COLS
_progRAM0:
        .res MAX_PROGRAM_SIZE
_progRAM1:
        .res MAX_PROGRAM_SIZE

charsperline = TERMINAL_BUFFER_COLS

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

;****** 00-1F ********* TIA REGISTERS ******************

INPTCTRL = $01     ;Input control. In same address space as TIA. write-only
VBLANK   = $01     ;VBLANK. D7=1:dump paddle caps to ground.     write-only
INPT0    = $08     ;Paddle Control Input 0                       read-only
INPT1    = $09     ;Paddle Control Input 1                       read-only
INPT2    = $0A     ;Paddle Control Input 2                       read-only
INPT3    = $0B     ;Paddle Control Input 3                       read-only

; ** some common alternate names for INPT0/1/2/3
INPT4B   = $08     ;Joystick 0 Fire 1                            read-only
INPT4A   = $09     ;Joystick 0 Fire 1                            read-only
INPT5B   = $0A     ;Joystick 1 Fire 0                            read-only
INPT5A   = $0B     ;Joystick 1 Fire 1                            read-only
INPT4R   = $08     ;Joystick 0 Fire 1                            read-only
INPT4L   = $09     ;Joystick 0 Fire 1                            read-only
INPT5R   = $0A     ;Joystick 1 Fire 0                            read-only
INPT5L   = $0B     ;Joystick 1 Fire 1                            read-only

INPT4    = $0C     ;Player 0 Fire Button Input                   read-only
INPT5    = $0D     ;Player 1 Fire Button Input                   read-only

AUDC0    = $15     ;Audio Control Channel   0                    write-only
AUDC1    = $16     ;Audio Control Channel   1                    write-only
AUDF0    = $17     ;Audio Frequency Channel 0                    write-only
AUDF1    = $18     ;Audio Frequency Channel 1                    write-only
AUDV0    = $19     ;Audio Volume Channel    0                    write-only
AUDV1    = $1A     ;Audio Volume Channel    1                    write-only

;****** 20-3F ********* MARIA REGISTERS ***************

BACKGRND = $20     ;Background Color                             write-only
P0C1     = $21     ;Palette 0 - Color 1                          write-only
P0C2     = $22     ;Palette 0 - Color 2                          write-only
P0C3     = $23     ;Palette 0 - Color 3                          write-only
WSYNC    = $24     ;Wait For Sync                                write-only
P1C1     = $25     ;Palette 1 - Color 1                          write-only
P1C2     = $26     ;Palette 1 - Color 2                          write-only
P1C3     = $27     ;Palette 1 - Color 3                          write-only
MSTAT    = $28     ;Maria Status                                 read-only
P2C1     = $29     ;Palette 2 - Color 1                          write-only
P2C2     = $2A     ;Palette 2 - Color 2                          write-only
P2C3     = $2B     ;Palette 2 - Color 3                          write-only
DPPH     = $2C     ;Display List List Pointer High               write-only
P3C1     = $2D     ;Palette 3 - Color 1                          write-only
P3C2     = $2E     ;Palette 3 - Color 2                          write-only
P3C3     = $2F     ;Palette 3 - Color 3                          write-only
DPPL     = $30     ;Display List List Pointer Low                write-only
P4C1     = $31     ;Palette 4 - Color 1                          write-only
P4C2     = $32     ;Palette 4 - Color 2                          write-only
P4C3     = $33     ;Palette 4 - Color 3                          write-only
CHARBASE = $34     ;Character Base Address                       write-only
CHBASE   = $34     ;Character Base Address                       write-only
P5C1     = $35     ;Palette 5 - Color 1                          write-only
P5C2     = $36     ;Palette 5 - Color 2                          write-only
P5C3     = $37     ;Palette 5 - Color 3                          write-only
OFFSET   = $38     ;Unused - Store zero here                     write-only
P6C1     = $39     ;Palette 6 - Color 1                          write-only
P6C2     = $3A     ;Palette 6 - Color 2                          write-only
P6C3     = $3B     ;Palette 6 - Color 3                          write-only
CTRL     = $3C     ;Maria Control Register                       write-only
P7C1     = $3D     ;Palette 7 - Color 1                          write-only
P7C2     = $3E     ;Palette 7 - Color 2                          write-only
P7C3     = $3F     ;Palette 7 - Color 3                          write-only


;****** 280-2FF ******* PIA PORTS AND TIMERS ************

SWCHA    = $280    ;P0+P1 Joystick Directional Input             read-write
CTLSWA   = $281    ;I/O Control for SCHWA                        read-write
SWACNT   = $281    ;VCS name for above                           read-write
SWCHB    = $282    ;Console Switches                             read-write
CTLSWB   = $283    ;I/O Control for SCHWB                        read-write
SWBCNT   = $283    ;VCS name for above                           read-write

INTIM    = $284    ;Iterval Timer Read                           read-only
TIM1T    = $294    ;Set 1    CLK Interval (838   nsec/interval)  write-only
TIM8T    = $295    ;Set 8    CLK Interval (6.7   usec/interval)  write-only
TIM64T   = $296    ;Set 64   CLK Interval (63.6  usec/interval)  write-only
T1024T   = $297    ;Set 1024 CLK Interval (858.2 usec/interval)  write-only
TIM64TI  = $29E    ;Interrupt timer 64T                          write-only

;XM
XCTRL    = $470    ; 7=YM2151 6=RAM@6k 5=RAM@4k 4=pokey@450 3=hsc 2=cart 1=RoF_bank1 0=RoF_bank2

; Pokey register relative locations, since its base may be different
; depending on the hardware.
PAUDF0   = $0    ; extra audio channels and frequencies
PAUDC0   = $1
PAUDF1   = $2
PAUDC1   = $3
PAUDF2   = $4
PAUDC2   = $5
PAUDF3   = $6
PAUDC3   = $7
PAUDCTL  = $8    ; Audio Control
PRANDOM  = $A    ; 17 bit polycounter pseudo random
PSKCTL   = $F    ; Serial Port control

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
; update status
        lda _cursor_row
        cmp #TERMINAL_BUFFER_ROWS-1
        bne _status_display
        lda #<_repl_last_row
        sta zone23 + TEXT_ZONE_ADDRESS_A_OFFSET_LO
        lda #>_repl_last_row
        sta zone23 + TEXT_ZONE_ADDRESS_A_OFFSET_HI
        lda #<(_repl_last_row + TERMINAL_BUFFER_COLS / 2)
        sta zone23 + TEXT_ZONE_ADDRESS_B_OFFSET_LO
        lda #>(_repl_last_row + TERMINAL_BUFFER_COLS / 2)
        sta zone23 + TEXT_ZONE_ADDRESS_B_OFFSET_HI
        rts
_status_display:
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
        lda #$18  ;Setup Palette 0
        sta P0C1
        lda #$28
        sta P0C2
        lda #$38
        sta P0C3
        lda #$48
        sta P1C1
        lda #$58
        sta P1C2
        lda #$68
        sta P1C3
        lda #$78
        sta P2C1
        lda #$88
        sta P2C2
        lda #$98
        sta P2C3
        lda #$A8
        sta P3C1
        lda #$B8
        sta P3C2
        lda #$C8
        sta P3C3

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
        sta CHARBASE
        rts
        
        .endproc