    processor 6502
    include "vcs.h"
    include "macro.h"

NTSC = 0
PAL60 = 1

    IFNCONST SYSTEM
SYSTEM = NTSC
    ENDIF

	MAC DRV
			brk
			nop
	ENDM

; ----------------------------------
; keyboard / controller tester
;
; GAME SELECT cycles between three screens:
;   0 - key code: SWCHA as two hex digits
;   1 - key code + two joysticks (P0 = SWCHA hi nibble + INPT4,
;       P1 = SWCHA lo nibble + INPT5), drawn as a cross: up/down bars,
;       left/right bars, fire in the middle; corner dots mark the glyph
;   2 - key code + four paddles (INPT0..INPT3, one hex byte per row)
;       + the four paddle buttons (SWCHA bits 7, 6, 3, 2; filled box =
;       pressed), as a pair of boxes per port: P0 = paddles 0 | 1,
;       P1 = paddles 2 | 3
;
; Each indicator has a small grey label above it: KEY (keyportari code),
; J0/J1 (joysticks), P0..P3 (paddles) and 0 1 / 2 3 over the paddle buttons.
;
; Frame layout (262 lines, NTSC and PAL60):
;   3 lines VSYNC, 21 lines prep (timer), 16 lines VBLANK sampling,
;   192 visible lines (6 slots x 32 lines: 16 gap (2 setup, 10 label,
;   4 spacer) + 8 glyph rows x 2),
;   30 lines overscan sampling
;
; Paddles: caps are dumped (VBLANK D7) during vblank of every other frame
; ("frame A") and released on its last vblank line. pcount advances once per
; two scanlines through the next two frames; each paddle latch holds the
; last count at which its INPTx still read uncharged, i.e. the paddle
; position. Readings are published at the start of the next frame A. The
; un-sampled vsync/prep lines of frame B are compensated by bumping pcount
; so the scale stays linear (readings that land in that gap round down).

; ----------------------------------
; constants


#if SYSTEM = NTSC
; NTSC Colors
RED = $43
YELLOW = $1f
WHITE = $0f
BLACK = 0
BROWN = $F1
GREY = $08
SCANLINES = 262
#else
; PAL Colors
; Mapped by Al_Nafuur @ AtariAge
RED = $65
YELLOW = $2E
WHITE = $0E
BLACK = 0
BROWN = $21
GREY = $08
SCANLINES = 262
#endif

NUM_MODES = 3
NUM_SLOTS = 6
PREP_TIMER = 24         ; TIM64T from line 3 (~cycle 9) -> expires ~cycle 30 of line 23
VBLANK_PAIRS = 8        ; lines 24..39
OVERSCAN_PAIRS = 15     ; 30 lines
PREP_COUNTS = 12        ; frame B lines 0..23 aren't sampled: 24 lines = 12 counts

; glyph source ids (see SRC_HI / LAYOUT)
S_KH  = 0
S_KL  = 1
S_P0H = 2
S_P0L = 3
S_P1H = 4
S_P1L = 5
S_P2H = 6
S_P2L = 7
S_P3H = 8
S_P3L = 9
S_PB0 = 10              ; paddle 0 | 1 buttons
S_PB1 = 11              ; paddle 2 | 3 buttons
S_J0  = 12
S_J1  = 13
S_BL  = 14
NUM_SRCS = 15

; ----------------------------------
; vars

  SEG.U VARS

    ORG $80

phase     ds 1          ; 0 = frame A (caps dumped), 1 = frame B
mode      ds 1          ; current screen
prev_sel  ds 1          ; last SWCHB select bit (0 = held)
pcount    ds 1          ; paddle sample counter (saturates at 255)
pad_lat   ds 4          ; paddle latches being measured
pad_val   ds 4          ; published paddle readings
key       ds 1          ; SWCHA this frame
keycol    ds 1          ; key row color
jtmp      ds 1
jmid      ds 1
lay_ix    ds 1
slot_ix   ds 1          ; slot * 4 during the visible kernel
gp0       ds 2          ; current P0 glyph pointer
gp1       ds 2          ; current P1 glyph pointer
src_lo    ds NUM_SRCS   ; glyph pointer lo byte per source id
slot_ptr  ds NUM_SLOTS * 4 ; per slot: p0 lo, p0 hi, p1 lo, p1 hi
slot_col  ds NUM_SLOTS  ; per slot color
joy_gfx   ds 16         ; joystick 0 glyph (8 rows) then joystick 1 glyph
lp0       ds 2          ; current P0 label pointer
lp1       ds 2          ; current P1 label pointer
lbl_ix    ds 1          ; LABELS index during the visible kernel
cur_col   ds 1          ; current slot color

; ----------------------------------
; macros

    ; sample all four paddles and advance the counter: 42 cycles max, clobbers X
	MAC SAMPLE
			ldx pcount
			bit INPT0
			bmi .+4
			stx pad_lat
			bit INPT1
			bmi .+4
			stx pad_lat+1
			bit INPT2
			bmi .+4
			stx pad_lat+2
			bit INPT3
			bmi .+4
			stx pad_lat+3
			inx
			beq .+4
			stx pcount
	ENDM

; ----------------------------------
; code

  SEG
    ORG $F000

Reset
CleanStart
    ; do the clean start macro
            CLEAN_START

            ; players stay put for the whole run
            ldx #0
            lda #40
            jsr resp_obj
            ldx #1
            lda #50
            jsr resp_obj
            sta WSYNC
            sta HMOVE
            ; labels live in the font page
            lda #>LABEL_FONT
            sta lp0+1
            sta lp1+1

;--------------------
; Program

ProgramKernel
			lda #2
			sta WSYNC         ; line 0
			sta VSYNC

            ; alternate frame A / B
            lda phase
            eor #1
            sta phase
            bne _frame_b
            ; frame A: dump paddle caps, publish the last two frames' readings
            lda #$82
            sta VBLANK
            lda pad_lat
            sta pad_val
            lda pad_lat+1
            sta pad_val+1
            lda pad_lat+2
            sta pad_val+2
            lda pad_lat+3
            sta pad_val+3
            jmp _vsync
_frame_b
            ; frame B: keep charging, account for the lines we won't sample
            lda #$02
            sta VBLANK
            lda pcount
            clc
            adc #PREP_COUNTS
            bcc _frame_b_count
            lda #$ff
_frame_b_count
            sta pcount
_vsync
	        sta WSYNC         ; line 1
    	    sta WSYNC         ; line 2
			lda #0
			sta WSYNC         ; line 3
			sta VSYNC         ; stop vertical sync, D1=0
            lda #PREP_TIMER
            sta TIM64T

;
; prep (timer covers lines 3..23)
;

            ; GAME SELECT: step mode on press
            lda SWCHB
            and #$02
            tax
            bne _no_select
            lda prev_sel
            beq _no_select
            ldy mode
            iny
            cpy #NUM_MODES
            bcc _set_mode
            ldy #0
_set_mode
            sty mode
_no_select
            stx prev_sel

            ; key code + paddle digits
            ldx #S_KH
            lda SWCHA
            sta key
            jsr byte_to_src
            lda pad_val
            jsr byte_to_src
            lda pad_val+1
            jsr byte_to_src
            lda pad_val+2
            jsr byte_to_src
            lda pad_val+3
            jsr byte_to_src

            ; key color: red when idle
            lda #RED
            ldy key
            iny
            beq _key_idle
            lda #WHITE
_key_idle
            sta keycol

            ; paddle buttons: pick one of the four PAIRS glyphs per port,
            ; index = left pressed * 2 + right pressed (SWCHA bit = 0 when pressed)
            lda key
            eor #$ff
            and #$c0          ; paddle 0 (bit 7), paddle 1 (bit 6)
            lsr
            lsr
            lsr               ; index * 8
            clc
            adc #<PAIRS
            sta src_lo+S_PB0
            lda key
            eor #$ff
            and #$0c          ; paddle 2 (bit 3), paddle 3 (bit 2)
            asl               ; index * 8
            clc
            adc #<PAIRS
            sta src_lo+S_PB1
            lda #joy_gfx
            sta src_lo+S_J0
            lda #joy_gfx+8
            sta src_lo+S_J1
            lda #<BLANK
            sta src_lo+S_BL

            ; joystick glyphs
            ldy #0
            bit INPT4
            bmi _fire0
            ldy #$18
_fire0
            lda key
            eor #$ff
            lsr
            lsr
            lsr
            lsr
            ldx #0
            jsr build_joy
            ldy #0
            bit INPT5
            bmi _fire1
            ldy #$18
_fire1
            lda key
            eor #$ff
            and #$0f
            ldx #8
            jsr build_joy

            ; resolve this mode's layout into slot pointers
            lda mode
            asl
            asl
            sta lay_ix
            asl
            adc lay_ix
            sta lay_ix        ; mode * 12
            sta lbl_ix
            ldy #0
_layout_loop
            ldx lay_ix
            lda LAYOUT,x
            tax
            lda src_lo,x
            sta slot_ptr,y
            lda SRC_HI,x
            sta slot_ptr+1,y
            inc lay_ix
            iny
            iny
            cpy #NUM_SLOTS * 4
            bne _layout_loop

            ; slot colors
            lda #YELLOW
            ldx #NUM_SLOTS - 1
_color_loop
            sta slot_col,x
            dex
            bpl _color_loop
            ldx mode
            ldy KEY_SLOT,x
            lda keycol
            sta slot_col,y

VblankWait
			lda INTIM
			bpl VblankWait

;
; vblank sampling, lines 24..39
;
            ldy #VBLANK_PAIRS - 1
_vblank_loop
            sta WSYNC
            SAMPLE
            dey
            sta WSYNC
            bpl _vblank_loop

            ; line 39: frame A releases the paddle caps and restarts the count
            lda phase
            bne _no_release
            lda #0
            sta pcount
            sta pad_lat
            sta pad_lat+1
            sta pad_lat+2
            sta pad_lat+3
_no_release
            lda #0
            sta VBLANK

;
; visible: 6 slots x (8 gap pairs + 8 glyph pairs) = 192 lines
;
            lda #0
            sta slot_ix
_slot_loop
            ; gap pair 0, line A: blank players, load this slot's glyphs/color
            sta WSYNC
            lda #0
            sta GRP0
            sta GRP1
            ldx slot_ix
            lda slot_ptr,x
            sta gp0
            lda slot_ptr+1,x
            sta gp0+1
            lda slot_ptr+2,x
            sta gp1
            lda slot_ptr+3,x
            sta gp1+1
            txa
            lsr
            lsr
            tax
            lda slot_col,x
            sta cur_col
            lda #GREY
            sta COLUP0
            sta COLUP1
            ; gap pair 0, line B: load this slot's labels
            sta WSYNC
            ldx lbl_ix
            lda LABELS,x
            sta lp0
            lda LABELS+1,x
            sta lp1
            inx
            inx
            stx lbl_ix
            SAMPLE
            ; gap pairs 1..5: label rows, 2 lines each
            ldy #4
_label_loop
            sta WSYNC
            lda (lp0),y
            sta GRP0
            lda (lp1),y
            sta GRP1
            SAMPLE
            dey
            sta WSYNC
            bpl _label_loop
            ; gap pair 6: blank, switch to the slot color
            sta WSYNC
            lda #0
            sta GRP0
            sta GRP1
            lda cur_col
            sta COLUP0
            sta COLUP1
            SAMPLE
            sta WSYNC
            ; gap pair 7
            sta WSYNC
            SAMPLE
            sta WSYNC
            ; glyph rows, 2 lines each
            ldy #7
_glyph_loop
            sta WSYNC
            lda (gp0),y
            sta GRP0
            lda (gp1),y
            sta GRP1
            SAMPLE
            dey
            sta WSYNC
            bpl _glyph_loop
            lda slot_ix
            clc
            adc #4
            sta slot_ix
            cmp #NUM_SLOTS * 4
            beq _overscan
            jmp _slot_loop

;
; overscan, 30 lines
;
_overscan
            ldy #OVERSCAN_PAIRS - 1
_overscan_loop
            sta WSYNC
            lda #2
            sta VBLANK
            lda #0
            sta GRP0
            sta GRP1
            SAMPLE
            dey
            sta WSYNC
            bpl _overscan_loop

			jmp ProgramKernel

    ; a = byte, x = source id: hex digit glyph pointers into src_lo,x / x+1; x += 2
byte_to_src
            tay
            and #$F0
            lsr
            sta src_lo,x
            tya
            and #$0F
            asl
            asl
            asl
            sta src_lo+1,x
            inx
            inx
            rts

    ; a = pressed bits (3 R, 2 L, 1 D, 0 U), y = fire pattern, x = glyph offset
build_joy
            sta jtmp
            sty jmid
            lda #0
            sta joy_gfx+5,x
            sta joy_gfx+2,x
            lsr jtmp          ; up
            lda #0
            bcc _up
            lda #$3C
_up
            sta joy_gfx+6,x
            ora #$81
            sta joy_gfx+7,x
            lsr jtmp          ; down
            lda #0
            bcc _down
            lda #$3C
_down
            sta joy_gfx+1,x
            ora #$81
            sta joy_gfx+0,x
            lsr jtmp          ; left
            bcc _left
            lda jmid
            ora #$C0
            sta jmid
_left
            lsr jtmp          ; right
            bcc _right
            lda jmid
            ora #$03
            sta jmid
_right
            lda jmid
            sta joy_gfx+4,x
            sta joy_gfx+3,x
            rts

    ; position object (x) at position (a)
    ; https://forums.atariage.com/topic/308513-a-working-horizontal-positioning-routine/
resp_obj
            cpx #2 ; ball/missile carry
            adc #0 ;
            sec   
            sta WSYNC               ;-- --
_resp_obj_loop
            sbc #15                 ;2   2
            bcs _resp_obj_loop      ;2*  4+
            eor #$07                ;2   6
            asl                     ;2   8
            asl                     ;2  10
            asl                     ;2  12
            asl                     ;2  14
            sta.w HMP0,x            ;5  19
            sta RESP0,x             ;4  23    
            rts

;-----------------------------------------------------------------------------------
; Tables

    ; glyph pointer hi byte per source id (font page, or RAM for joysticks)
SRC_HI
    byte >HEXDIGITS, >HEXDIGITS                         ; key
    byte >HEXDIGITS, >HEXDIGITS, >HEXDIGITS, >HEXDIGITS ; paddles 0, 1
    byte >HEXDIGITS, >HEXDIGITS, >HEXDIGITS, >HEXDIGITS ; paddles 2, 3
    byte >PAIRS, >PAIRS                                 ; paddle buttons
    byte 0, 0                                           ; joysticks
    byte >BLANK                                         ; blank

    ; per mode, per slot: P0 source, P1 source
LAYOUT
    ; 0: key code
    byte S_BL, S_BL,  S_BL, S_BL,  S_KH, S_KL,  S_BL, S_BL,  S_BL, S_BL,  S_BL, S_BL
    ; 1: key code + joysticks
    byte S_BL, S_BL,  S_BL, S_BL,  S_KH, S_KL,  S_J0, S_J1,  S_BL, S_BL,  S_BL, S_BL
    ; 2: key code + paddles + paddle buttons
    byte S_KH, S_KL,  S_P0H, S_P0L,  S_P1H, S_P1L,  S_P2H, S_P2L,  S_P3H, S_P3L,  S_PB0, S_PB1

    ; per mode, per slot: P0 label, P1 label (lo bytes in the font page)
LABELS
    ; 0: key code
    byte <BLANK, <BLANK,  <BLANK, <BLANK,  <L_KE, <L_Y,  <BLANK, <BLANK,  <BLANK, <BLANK,  <BLANK, <BLANK
    ; 1: key code + joysticks
    byte <BLANK, <BLANK,  <BLANK, <BLANK,  <L_KE, <L_Y,  <L_J0, <L_J1,  <BLANK, <BLANK,  <BLANK, <BLANK
    ; 2: key code + paddles + paddle buttons
    byte <L_KE, <L_Y,  <L_P0, <BLANK,  <L_P1, <BLANK,  <L_P2, <BLANK,  <L_P3, <BLANK,  <L_01, <L_23

    ; slot holding the key code per mode (colored by key activity)
KEY_SLOT
    byte 2, 2, 0

;-----------------------------------------------------------------------------------
; Font

    ORG $FE00

HEXDIGITS
DIGIT_0
    byte %00000000
    byte %11111111
    byte %11000011
    byte %11000011
    byte %11000011
    byte %11000011
    byte %11000011
    byte %11111111
DIGIT_1
    byte %00000000
    byte %11111111
    byte %00011000
    byte %00011000
    byte %00011000
    byte %00011000
    byte %00011000
    byte %11111000
DIGIT_2
    byte %00000000
    byte %11111111
    byte %11000000
    byte %11000000
    byte %11111111
    byte %00000011
    byte %00000011
    byte %11111111
DIGIT_3
    byte %00000000
    byte %11111111
    byte %00000011
    byte %00000011
    byte %11111111
    byte %00000011
    byte %00000011
    byte %11111111
DIGIT_4
    byte %00000000
    byte %00000011
    byte %00000011
    byte %00000011
    byte %11111111
    byte %11000011
    byte %11000011
    byte %11000011
DIGIT_5
    byte %00000000
    byte %11111111
    byte %00000011
    byte %00000011
    byte %11111111
    byte %11000000
    byte %11000000
    byte %11111111
DIGIT_6
    byte %00000000
    byte %11111111
    byte %11000011
    byte %11000011
    byte %11111111
    byte %11000000
    byte %11000000
    byte %11111111
DIGIT_7
    byte %00000000
    byte %00000011
    byte %00000011
    byte %00000011
    byte %00000011
    byte %00000011
    byte %00000011
    byte %11111111
DIGIT_8
    byte %00000000
    byte %11111111
    byte %11000011
    byte %11000011
    byte %11111111
    byte %11000011
    byte %11000011
    byte %11111111
DIGIT_9
    byte %00000000
    byte %00000011
    byte %00000011
    byte %00000011
    byte %11111111
    byte %11000011
    byte %11000011
    byte %11111111
DIGIT_A
    byte %00000000
    byte %11000011
    byte %11000011
    byte %11000011
    byte %11111111
    byte %11000011
    byte %11000011
    byte %11111111
DIGIT_B
    byte %00000000
    byte %11111100
    byte %11000011
    byte %11000011
    byte %11111111
    byte %11000011
    byte %11000011
    byte %11111100
DIGIT_C
    byte %00000000
    byte %11111111
    byte %11000000
    byte %11000000
    byte %11000000
    byte %11000000
    byte %11000000
    byte %11111111
DIGIT_D
    byte %00000000
    byte %11111100
    byte %11000011
    byte %11000011
    byte %11000011
    byte %11000011
    byte %11000011
    byte %11111100
DIGIT_E
    byte %00000000
    byte %11111111
    byte %11000000
    byte %11000000
    byte %11111111
    byte %11000000
    byte %11000000
    byte %11111111
DIGIT_F
    byte %00000000
    byte %11000000
    byte %11000000
    byte %11000000
    byte %11111111
    byte %11000000
    byte %11000000
    byte %11111111

BLANK
    byte 0, 0, 0, 0, 0, 0, 0, 0
    ; two button boxes per glyph (left | right), filled = pressed;
    ; indexed by left * 2 + right, 8 bytes each
PAIRS
PAIR_OFF_OFF
    byte %00000000
    byte %11100111
    byte %10100101
    byte %10100101
    byte %10100101
    byte %10100101
    byte %10100101
    byte %11100111
PAIR_OFF_ON
    byte %00000000
    byte %11100111
    byte %10100111
    byte %10100111
    byte %10100111
    byte %10100111
    byte %10100111
    byte %11100111
PAIR_ON_OFF
    byte %00000000
    byte %11100111
    byte %11100101
    byte %11100101
    byte %11100101
    byte %11100101
    byte %11100101
    byte %11100111
PAIR_ON_ON
    byte %00000000
    byte %11100111
    byte %11100111
    byte %11100111
    byte %11100111
    byte %11100111
    byte %11100111
    byte %11100111
    ; 3x5 labels, two characters per player (bits 7-5 and 2-0, matching the
    ; button boxes), 5 rows each, bottom row first
LABEL_FONT
L_KE
    byte %10100111
    byte %10100100
    byte %11000110
    byte %10100100
    byte %10100111
L_Y
    byte %01000000
    byte %01000000
    byte %01000000
    byte %10100000
    byte %10100000
L_J0
    byte %11100111
    byte %10100101
    byte %00100101
    byte %00100101
    byte %00100111
L_J1
    byte %11100111
    byte %10100010
    byte %00100010
    byte %00100110
    byte %00100010
L_P0
    byte %10000111
    byte %10000101
    byte %11000101
    byte %10100101
    byte %11000111
L_P1
    byte %10000111
    byte %10000010
    byte %11000010
    byte %10100110
    byte %11000010
L_P2
    byte %10000111
    byte %10000100
    byte %11000010
    byte %10100001
    byte %11000110
L_P3
    byte %10000110
    byte %10000001
    byte %11000010
    byte %10100001
    byte %11000110
L_01
    byte %11100111
    byte %10100010
    byte %10100010
    byte %10100110
    byte %11100010
L_23
    byte %11100110
    byte %10000001
    byte %01000010
    byte %00100001
    byte %11000110
FONT_END

    ; the glyph and label pointers share one hi byte, so everything must stay in this page
    IF (>(FONT_END-1)) != (>HEXDIGITS)
        ECHO "keytest: font page overflow"
        ERR
    ENDIF

;-----------------------------------------------------------------------------------
; the CPU reset vectors

    ORG $FFFA

    .word Reset          ; NMI
    .word Reset          ; RESET
    .word ProgramKernel  ; IRQ

    END