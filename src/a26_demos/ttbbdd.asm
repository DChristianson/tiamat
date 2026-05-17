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

time      ds 2
time_lo
time_hi

options   ds 1
pattern   ds 1

keypad_0  ds 1
paddle_0  ds 1
paddle_1  ds 1

user_amp  ds 1
user_freq ds 2
user_freq_lo
user_freq_hi

ZP_PLAY = .

; ----------------------------------
; code

  SEG
    ORG $F000

Reset
CleanStart
    ; do the clean start macro
            CLEAN_START
	; load player
			ldx #TIATUNE_SIZE
_load_player_loop
			lda TIATUNE_START,x
			sta ZP_PLAY,x
			dex
			bpl _load_player_loop
	; setup freq
			lda #$ff
			sta Freq0L
			lda #$00
			sta Freq0H
			lda #%00110011
			sta WF0
			lda #8
			sta Vol0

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
        
			ldx #0
VblankWait
			lda INTIM
			bpl VblankWait
			stx VBLANK

			ldx #192
_program_header_loop
            sta WSYNC
            dex
            bne _program_header_loop

			ldx #20
_program_footer_loop
            sta WSYNC
            dex
            bpl _program_footer_loop

			jmp ProgramKernel

;--------------------
; Player

PlayerKernel

    ; 3 scanlines of vertical sync signal to follow

            ldx #%10000010
            stx VSYNC               ; turn ON VSYNC bit 1
			stx VBLANK

            sta WSYNC               ; wait a scanline
			DRV
			; increment time clock
			clc
			lda time_lo
			adc #1
			sta time_lo
			lda time_hi
			adc #0
			sta time_hi

            sta WSYNC               ; another
			DRV
            sta WSYNC               ; another = 3 lines total
			DRV
            lda #0
			sta VSYNC               ; turn OFF VSYNC bit 1
                                    ; BUGBUG: does this have to be at WSYNC
    ; 37 scanlines of vertical blank to follow

			; p0 input
			sta WSYNC
			DRV
			ldx paddle_0
			lda BASE_FREQ_LO,x
			sta user_freq_lo
			lda BASE_FREQ_HI,x
			sta user_freq_hi

			; p1 input
			sta WSYNC
			DRV
			lda paddle_1
			lsr
			lsr
			lsr
			lsr
			sta user_amp

            ldx #33    ; vblank timer will land us ~ on scanline 34
_end_vblank_loop
			sta WSYNC
			DRV
            dex
            bne _end_vblank_loop
			sta WSYNC
            stx VBLANK
			DRV


;
; end vblank
;

			ldx #192
_header_loop
            sta WSYNC
			stx COLUBK
			DRV
			bit INPT0
			bmi _skip_p0
			stx paddle_0
_skip_p0
			bit INPT1
			bmi _skip_p1
			stx paddle_1
_skip_p1
            dex
            bne _header_loop
  			stx COLUBK

			ldx #20
_footer_loop
            sta WSYNC
			DRV
            dex
            bpl _footer_loop

			lsr paddle_0
			lsr paddle_0

			jmp PlayerKernel


;-----------------------------------------------------------------------------------
; TIUNA driver
;


;-----------------------------------------------------------------------------------
; TIATUNE driver
;

TIATUNE_START
LoopV0
.sum0L = ZP_PLAY + (. - TIATUNE_START) + 1
    lda     #0                  ;2    2
Freq0L = ZP_PLAY + (. - TIATUNE_START) + 1
    adc     #0                  ;2    4 NOTE: assume CF==0!
    sta     .sum0L              ;3    7
.sum0H = ZP_PLAY + (. - TIATUNE_START) + 1
    lda     #0                  ;2    9
Freq0H = ZP_PLAY + (. - TIATUNE_START) + 1
    adc     #0                  ;2   11
    sta     .sum0H              ;3   14
	bcc EndV0                   ;2/3 16
UpdateV0 
.wf0 = ZP_PLAY + (. - TIATUNE_START) + 1
    lda #1                      ;2   18
	bne .contWF0                ;2/3 20
WF0 = ZP_PLAY + (. - TIATUNE_START) + 1
	lda #1                      ;2   22
.contWF0
	asl                         ;2   23/24 
	sta .wf0                    ;3   26 
    bcs .loadV0                 ;2/3 29
    lda #0                      ;2   31
	byte $2c                    
.loadV0
Vol0 = ZP_PLAY + (. - TIATUNE_START) + 1
	lda #0                      ;2   32
	sta AUDV0                   ;3   35
EndV0
	rti                         ;6   41
TIATUNE_SIZE = . - TIATUNE_START

;-----------------------------------------------------------------------------------
; base frequency table

    ORG $FE00

BASE_FREQ_LO
    byte <1024
    byte <2048
    byte <3072
    byte <4096
    byte <5120
    byte <6144
    byte <7168
    byte <8192
    byte <9216
    byte <10240
    byte <11264
    byte <12288
    byte <13312
    byte <14336
    byte <15360
    byte <16384
    byte <17408
    byte <18432
    byte <19456
    byte <20480
    byte <21504
    byte <22528
    byte <23552
    byte <24576
    byte <25600
    byte <26624
    byte <27648
    byte <28672
    byte <29696
    byte <30720
    byte <31744
    byte <32768
    byte <33792
    byte <34816
    byte <35840
    byte <36864
    byte <37888
    byte <38912
    byte <39936
    byte <40960
    byte <41984
    byte <43008
    byte <44032
    byte <45056
    byte <46080
    byte <47104
    byte <48128
    byte <49152
    byte <50176
    byte <51200
    byte <52224
    byte <53248
    byte <54272
    byte <55296
    byte <56320
    byte <57344
    byte <58368
    byte <59392
    byte <60416
    byte <61440
    byte <62464
    byte <63488
    byte <64512
BASE_FREQ_HI
    byte >1024
    byte >2048
    byte >3072
    byte >4096
    byte >5120
    byte >6144
    byte >7168
    byte >8192
    byte >9216
    byte >10240
    byte >11264
    byte >12288
    byte >13312
    byte >14336
    byte >15360
    byte >16384
    byte >17408
    byte >18432
    byte >19456
    byte >20480
    byte >21504
    byte >22528
    byte >23552
    byte >24576
    byte >25600
    byte >26624
    byte >27648
    byte >28672
    byte >29696
    byte >30720
    byte >31744
    byte >32768
    byte >33792
    byte >34816
    byte >35840
    byte >36864
    byte >37888
    byte >38912
    byte >39936
    byte >40960
    byte >41984
    byte >43008
    byte >44032
    byte >45056
    byte >46080
    byte >47104
    byte >48128
    byte >49152
    byte >50176
    byte >51200
    byte >52224
    byte >53248
    byte >54272
    byte >55296
    byte >56320
    byte >57344
    byte >58368
    byte >59392
    byte >60416
    byte >61440
    byte >62464
    byte >63488
    byte >64512

;-----------------------------------------------------------------------------------
; the CPU reset vectors

    ORG $FFFA

    .word Reset          ; NMI
    .word Reset          ; RESET
    .word ZP_PLAY        ; IRQ

    END