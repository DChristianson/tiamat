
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

heap ds 64

frame ds 1

channel_cycle_speed
channel_cycle_speed_0 ds 1
channel_cycle_speed_1 ds 1

channel_timer_lo
channel_timer_0_lo   ds 1
channel_timer_1_lo   ds 1
channel_timer_hi
channel_timer_0_hi   ds 1
channel_timer_1_hi   ds 1

channel_note
channel_note_0 ds 1
channel_note_1 ds 1

channel_tuning
channel_tuning_0 ds 1
channel_tuning_1 ds 1

channel_playback_index
channel_playback_index_0 ds 1
channel_playback_index_1 ds 1

channel_stack_frame
channel_stack_frame_0 ds 1
channel_stack_frame_1 ds 1

channel_stack
CHANNEL_STACK_BOTTOM = .
channel_stack_0 ds CHANNEL_STACK_DEPTH
CHANNEL_0_STACK_TOP = . - CHANNEL_STACK_BOTTOM
channel_stack_1 ds CHANNEL_STACK_DEPTH
CHANNEL_1_STACK_TOP = . - CHANNEL_STACK_BOTTOM

audcx ds 2
audfx ds 2
audvx ds 2

display_address
display_address_5 ds 2
display_address_4 ds 2
display_address_3 ds 2
display_address_2 ds 2
display_address_1 ds 2
display_address_0 ds 2

tmp_channel_speed
tmp_channel_ptr ds 1
tmp_operator    ds 1
tmp_save_stack  ds 1
tmp_blit_rows_count ds 1
tmp_blit_rows_left  ds 1
; ----------------------------------
; code

  SEG
    ORG $F000

Reset
CleanStart
    ; do the clean start macro
            CLEAN_START
	; load player
			jsr init_demo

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

            inc frame

            jmp tiamat_play
tiamat_play_return
            jsr tiamat_update

;
; end vblank
;
        
			ldx #0
VblankWait
			lda INTIM
			bpl VblankWait
			stx VBLANK
            ldx #5
_update_audio_loop
            ; unbuffer audio
            lda audcx,x
            sta AUDC0,x
            dex
            bpl _update_audio_loop
            
            DRAW_PROGRAM

			ldx #28
_program_control_display_loop
            sta WSYNC
            dex
            bpl _program_control_display_loop

			ldx #30
_program_footer_loop
            sta WSYNC
            dex
            bpl _program_footer_loop

			jmp ProgramKernel


    #include "_tiamat.asm"
    #include "_sprites.asm"
    #include "_display.asm"
    #include "_examples.asm"

    .align 256

    #include "_font.asm"

;-----------------------------------------------------------------------------------
; the CPU reset vectors

    ORG $FFFA

    .word Reset          ; NMI
    .word Reset          ; RESET
    .word Reset          ; IRQ

    END