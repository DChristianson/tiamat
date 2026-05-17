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
; constants


#if SYSTEM = NTSC
; NTSC Colors
RED = $43
YELLOW = $1f
WHITE = $0f
BLACK = 0
BROWN = $F1
SCANLINES = 262
#else
; PAL Colors
; Mapped by Al_Nafuur @ AtariAge
RED = $65
YELLOW = $2E
WHITE = $0E
BLACK = 0
BROWN = $21
SCANLINES = 262
#endif


; ----------------------------------
; vars

  SEG.U VARS

    ORG $80

swcha_hi  ds 2
swcha_lo  ds 2


; ----------------------------------
; code

  SEG
    ORG $F000

Reset
CleanStart
    ; do the clean start macro
            CLEAN_START

;--------------------
; Program

ProgramKernel
			lda #$82
			sta WSYNC
			sta VSYNC
			sta VBLANK
			lda #$2C
			sta TIM64T

	        sta WSYNC         ; 1st line of vertical sync
    	    sta WSYNC         ; 2nd line of vertical sync
			lda #0
			sta WSYNC         ; 3rd line of vertical sync
			sta VSYNC         ; stop vertical sync, D1=0

;
; end vblank
;
        
            ; track value of SWCHA
            lda #>HEXDIGITS
            sta swcha_hi+1
            sta swcha_lo+1
			lax SWCHA
            and #$0F
            asl
            asl
            asl
            sta swcha_lo
            txa
            and #$F0
            lsr
            sta swcha_hi
            txa
            eor #$ff
            bne ._keypress
            lda #RED
            byte $2c
._keypress
            lda #WHITE


            ; position player 0
            sta COLUP0
            sta COLUP1
            ldx #0
            lda #40
            jsr resp_obj
            ldx #1
            lda #50
            jsr resp_obj
            sta WSYNC
            sta HMOVE

            ldx #0
VblankWait
			lda INTIM
			bpl VblankWait
			stx VBLANK

			ldx #80
            jsr skip_lines

            ldy #7
display_loop
            sta WSYNC
            lda (swcha_hi),y
            sta GRP0
            lda (swcha_lo),y
            sta GRP1
            sta WSYNC
            dey
            bpl display_loop

            ldx #116
            jsr skip_lines

			jmp ProgramKernel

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

skip_lines
            sta WSYNC
            dex
            bpl skip_lines
            rts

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

;-----------------------------------------------------------------------------------
; the CPU reset vectors

    ORG $FFFA

    .word Reset          ; NMI
    .word Reset          ; RESET
    .word ProgramKernel  ; IRQ

    END