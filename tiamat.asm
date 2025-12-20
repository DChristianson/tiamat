
  processor 6502
    include "vcs.h"
    include "macro.h"
    include "bank_switch_f8.h"

NTSC = 0
PAL60 = 1

    IFNCONST SYSTEM
SYSTEM = NTSC
    ENDIF

SUPERCHIP = 1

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
heap_read = heap
heap_write = heap

; Ux controls
example ds 1
cursor  ds 1
player_input    ds 1 ; debounced input

; playback controls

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

channel_display_index
channel_display_index_0 ds 1
channel_display_index_1 ds 1

channel_stack_frame
channel_stack_frame_0 ds 1
channel_stack_frame_1 ds 1

channel_stack
CHANNEL_STACK_BOTTOM = .
channel_stack_0 ds CHANNEL_STACK_DEPTH
CHANNEL_0_STACK_TOP = . - CHANNEL_STACK_BOTTOM
channel_stack_1 ds CHANNEL_STACK_DEPTH
CHANNEL_1_STACK_TOP = . - CHANNEL_STACK_BOTTOM

audcx = AUDC0
audfx = AUDF0
audvx = AUDV0
; audcx ds 2
; audfx ds 2
; audvx ds 2
audqx ds 2


local_overlay = .

    ORG local_overlay ; update

tmp_player_input     ds 1
tmp_operator         ds 1
tmp_operator_jump
tmp_operator_jump_lo ds 1
tmp_operator_jump_hi ds 1
compile_last_gate_index ds 1
compile_event_counter ds 1
compile_read_index ds 1

    ORG local_overlay ; display

display_address
display_address_5 ds 2
display_address_4 ds 2
display_address_3 ds 2
display_address_2 ds 2
display_address_1 ds 2
display_address_0 ds 2
display_address_stack = . - 1

tmp_save_stack      ds 1
tmp_blit_rows_count ds 1
tmp_blit_rows_left  ds 1

   SEG.U SCRAM
    
    SC_START

    SC_DS DISPLAY, 128

display_read = SC_READ_DISPLAY
display_write = SC_WRITE_DISPLAY

; ----------------------------------
; code

    SEG CODE

    START_BANK 0


    END_BANK


    START_BANK 1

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

;; input
jx_update
            lda SWCHA
            lsr
            lsr
            lsr
            lsr
_jx_update_loop
            sta tmp_player_input
            lda #$80
            and INPT4
            ora tmp_player_input
            sta tmp_player_input
            bmi ._jx_game_skip_push
            eor player_input ; debounce
            bpl ._jx_game_skip_push
            lda cursor
            bne ._jx_advance_tuning

            jsr advance_example
            jmp jx_on_move_return
._jx_advance_tuning
            ldx #0
            jsr advance_tuning
            jmp jx_on_move_return
._jx_game_skip_push
            lda tmp_player_input
            and #$0f
            eor #$0f
            and player_input ; debounce
            beq jx_on_move_return
            lsr
            lsr
            ldx cursor
            lsr
            ; left
            bcs ._jx_game_skip_left
            dex
._jx_game_skip_left
            lsr
            ; right
            bcs ._jx_game_skip_right
            inx
._jx_game_skip_right
            txa 
            and #$01
            sta cursor
jx_on_move_return
            lda tmp_player_input
            sta player_input



            jmp tiamat_play
tiamat_play_return
            jsr tiamat_update


;TODO:            DISPLAY_UPDATE

;
; end vblank
;
        
			ldx #0
VblankWait
			lda INTIM
			bpl VblankWait
			stx VBLANK

           lda channel_tuning_0
            cmp #3
            bmi ._miss_quarter_tuning
            jsr tiamat_update
._miss_quarter_tuning

; BUGBUG buffered audio
;             ldx #5
; _update_audio_loop
;             ; unbuffer audio
;             lda audcx,x
;             sta AUDC0,x
;             dex
;             bpl _update_audio_loop
            
            DRAW_PROGRAM

            lda channel_tuning_0
            cmp #2
            bmi ._miss_half_tuning
            jsr tiamat_update
._miss_half_tuning

            sta WSYNC

            DRAW_MENU

            sta WSYNC

			ldx #30
_program_footer_loop
            sta WSYNC
            dex
            bpl _program_footer_loop

           lda channel_tuning_0
            cmp #3
            bmi ._miss_end_tuning
            jsr tiamat_update
._miss_end_tuning

			jmp ProgramKernel


    #include "_tiamat.asm"
    #include "_sprites.asm"
    #include "_display.asm"
    #include "_examples.asm"

    #include "_tunings.asm"

    #include "_font.asm"
    #include "_menu.asm"

    END_BANK