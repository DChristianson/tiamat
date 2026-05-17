
  processor 6502
    include "vcs.h"
    include "macro.h"
    include "bank_switch_f8.h"

NTSC = 1
PAL60 = 0

SUPERCHIP = 1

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

; game control
MODE_SELECT     = $00
MODE_PLAYBACK   = $80
MASK_WF         = $0f
OPTIONS_TIATUNE = $00
OPTIONS_TIUNA   = $10

; ----------------------------------
; vars

  SEG.U VARS

    ORG $80

; ----------------------------------
; code

    START_BANK 0


    END_BANK


    START_BANK 1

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

VblankWait
			lda INTIM
			bpl VblankWait
			stx VBLANK
            
_loop_start            
            sta WSYNC          ;-----
            sta HMOVE          ;3   3
            stx AUDF1          ;3   6
            lda r0             ;3 10 
            sta GRP0           ;3  13
            lda r1             ;3  16
            sta GRP1           ;3  19
            lda r2             ;3  22
            sta GRP0           ;3  25
            lda r3             ;3  28
            sta GRP0           ;3  31
            lda r4             ;3  34
            sta GRP0           ;3  37
            lda r5             ;3  40
            sta GRP0           ;3  43
            kda --             ;2  45
            sta HMP0           ;3  48
            sta HMP1           ;3  51
            dec freq_sync      ;5  56
            bne ._next         ;2  58
            lda freq_acc_0     ;3  61
            clc                ;2  63
            adc freq_inc_0     ;2  65
            ldx freq_0         ;3  68
            bcc ._inc          ;2  70
            inx                ;2  72
._inc
            sta freq_acc_0     ;3  75
            stx freq_sync
._next 
            sta WSYNC
            sta HMOVE
            sta AUDF0

			jmp ProgramKernel


; Program
;--------------------

    END_BANK