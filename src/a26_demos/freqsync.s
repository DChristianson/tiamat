; freqsync.s - Atari 2600 test: alternating AUDF0 values at a fixed scanline cycle
;
; Supersedes tone.s, tonesync and desync.s (see git history for those).
;
; Channel 0 plays AUDC0 = AUDC at a fixed volume while AUDF0 alternates between F1 and
; F2, switching every PERIOD scanlines. The TIA clocks the audio divider twice per
; scanline (around cycles 2 and 26), so rewriting AUDF0 at chosen moments can make the
; divider reach or skip its compare value; this ROM lets you pick the values and the
; period and listen.
;
; Every scanline of the frame, kernel included, starts with
;
;       sta WSYNC
;       stx AUDF0               ; X = the value scheduled on the previous line
;
; so AUDF0 is written on the same cycle of every line (the store's last cycle, cycle 2
; counting from 0 at the start of the line; the "3" in the cycle comments). The rest of
; the line then schedules the next line's value with NEXT_AUDF. X holds that value
; everywhere: no code in this file may use X for anything else. The pattern counter
; (hold) runs across frames, since 262 lines isn't a multiple of most periods.
;
; Screen, top to bottom: AUDC, F1, F2 and PERIOD, each a small label over two large hex
; digits. The selected one has a highlighted background and a yellow label. F1's digits
; are blue and F2's red; the strip at the bottom colors each scanline by the value
; written on it (blue F1, red F2, black anything else, like the AUDF0 = 0 sync line), so
; it shows the pattern itself, rolling from frame to frame when 262 isn't a multiple of
; 2 * PERIOD.
;
; Controls (left joystick and console):
;   up/down          select AUDC, F1, F2 or PERIOD (wraps)
;   left/right       lower or raise the selected value (wraps; auto-repeats when held)
;                    AUDC $0-$F, F1 and F2 $00-$1F, PERIOD $01-$FF scanlines
;   fire, Reset      re-sync: AUDF0 = 0 for one scanline, then restart the pattern on F1
;   Select           restore the defaults (AUDC 4, F1 $18, F2 $08, PERIOD 8: the old
;                    tonesync ROM) and re-sync
;
; Changing F1 or F2 keeps the pattern running (the new value takes over its half of the
; pattern from the next scanline); changing PERIOD takes effect at the next switch.
;
; Frame: 3 lines vsync, 37 lines vblank (input, one piece per scanline), 192 visible,
; 30 overscan. Vblank and overscan lines call AudioLine, which leaves each line's work at
; most CHUNK_CYCLES cycles (see AudioLine).
;
; Built with ca65/ld65 (see a26_ca65.cfg), with -D SYSTEM_NTSC or -D SYSTEM_PAL60 for
; the colors.

        .include "atari2600.inc"
        .feature line_continuations +

; ----------------------------------
; constants

.ifdef SYSTEM_PAL60
; PAL colors, mapped by Al_Nafuur @ AtariAge (as in tiamat.asm)
COLOR_F1 = $D8                  ; blue
COLOR_F2 = $66                  ; red
COLOR_SELECTED = $2E            ; yellow
.else
COLOR_F1 = $88                  ; blue
COLOR_F2 = $46                  ; red
COLOR_SELECTED = $1E            ; yellow
.endif
COLOR_DIGITS = $0E              ; white, for AUDC and PERIOD
COLOR_LABEL = $08               ; grey
COLOR_SELECTED_BG = $04         ; dark grey

AUDV_VALUE = 8

; defaults (the old tonesync ROM)
DEFAULT_AUDC = 4
DEFAULT_F1 = $18
DEFAULT_F2 = $08
DEFAULT_PERIOD = 8

; parameters, in screen order (index into params, ParamMin and ParamMax)
PARAM_AUDC = 0
PARAM_F1 = 1
PARAM_F2 = 2
PARAM_PERIOD = 3
NUM_PARAMS = 4

REPEAT_DELAY = 24               ; frames held before left/right repeats
REPEAT_RATE = 3                 ; frames between repeats

; joystick 0 bits in SWCHA (0 = pressed; joy and joy_new hold them inverted)
JOY_RIGHT = $80
JOY_LEFT = $40
JOY_DOWN = $20
JOY_UP = $10

; button bits in btn, btn_prev and btn_new (1 = pressed)
BTN_SYNC = $01                  ; fire or Game Reset
BTN_SELECT = $02                ; Game Select

SCORE_MODE = $02                ; CTRLPF: left playfield in COLUP0, right in COLUP1
QUAD_WIDTH = $07                ; NUSIZx

; player positions: the two digits sit side by side in the middle of the screen, and
; player 0 also draws pixels 20-27 of each label (see the label tables)
P1_X = 48                       ; high digit
P0_X = 80                       ; low digit, and the right end of the labels

; frame layout
FRAME_LINES = 262
VSYNC_LINES = 3
VBLANK_LINES = 37
VISIBLE_LINES = 192
OVERSCAN_LINES = 30
.assert VSYNC_LINES + VBLANK_LINES + VISIBLE_LINES + OVERSCAN_LINES = FRAME_LINES, \
        error, "frame isn't 262 lines"

; visible layout
TOP_LINES = 8
LABEL_ROWS = 5
LABEL_ROW_LINES = 2
LABEL_LINES = LABEL_ROWS * LABEL_ROW_LINES
GLYPH_ROWS = 7
GLYPH_ROW_LINES = 3
GLYPH_LINES = GLYPH_ROWS * GLYPH_ROW_LINES
BAND_START_LINES = 1            ; colors for the label
MID_LINES = 3                   ; clear the label, colors for the digits
END_LINES = 3                   ; clear the digits
BAND_LINES = BAND_START_LINES + LABEL_LINES + MID_LINES + GLYPH_LINES + END_LINES
STRIP_GAP_LINES = 6
STRIP_LINES = 20
BOTTOM_LINES = 6
.assert TOP_LINES + NUM_PARAMS * BAND_LINES + STRIP_GAP_LINES + STRIP_LINES \
        + BOTTOM_LINES = VISIBLE_LINES, error, "visible area isn't 192 lines"

; AudioLine returns by cycle 30 and the caller's jsr must start by cycle 67 so that
; AudioLine's sta WSYNC starts by cycle 73 (its write lands by cycle 75, the last cycle
; of the line). Every piece of vblank/overscan work between two AudioLine calls must
; fit in this many cycles, worst case.
CHUNK_CYCLES = 37

; ----------------------------------
; vars

        .zeropage

params:                         ; NUM_PARAMS values, in PARAM_* order
audc:            .res 1
f1:              .res 1
f2:              .res 1
period:          .res 1
sel:             .res 1         ; selected parameter
hold:            .res 1         ; scanlines left before X and audf_other swap
audf_other:      .res 1         ; the value X swaps to when hold runs out
audc_cur:        .res 1         ; AUDC0 as last written
old_f1:          .res 1         ; f1 and f2 before this frame's input
old_f2:          .res 1
joy:             .res 1         ; joystick 0 directions held (1 = pressed)
joy_prev:        .res 1
joy_new:         .res 1         ; directions pressed this frame
step:            .res 1         ; JOY_LEFT / JOY_RIGHT to apply this frame
repeat:          .res 1         ; frames until the next auto-repeat
btn:             .res 1         ; BTN_* held
btn_prev:        .res 1
btn_new:         .res 1         ; BTN_* pressed this frame
band_bg:         .res NUM_PARAMS ; background color per band
band_label:      .res NUM_PARAMS ; label color per band
glyph_ptrs:      .res NUM_PARAMS * 4 ; per band: low digit (player 0), high digit (player 1)
colors:          .res 32        ; strip color for each AUDF value

; ----------------------------------
; macros

; Schedule the next line's AUDF0 value in X: count hold down and, when it runs out,
; reload it from period and swap X with audf_other. 8 cycles, or 21 on a swap
; (one more if the branch crosses a page). Clobbers A and the flags.
.macro NEXT_AUDF
        .local keep
        dec hold                ; 5  5
        bne keep                ; 2  7  (3 when taken: 8)
        lda period              ; 3 10
        sta hold                ; 3 13
        lda audf_other          ; 3 16
        stx audf_other          ; 3 19
        tax                     ; 2 21
keep:
.endmacro

; Start a vblank/overscan scanline; the code after it, up to the next AUDIO_LINE, is that
; line's work (at most CHUNK_CYCLES cycles). Counts lines in vblank_lines.
.macro AUDIO_LINE
        jsr AudioLine
        vblank_lines .set vblank_lines + 1
.endmacro

; n scanlines with no other work. Clobbers Y.
.macro IDLE_LINES n
        .local loop
        ldy #n
loop:   jsr AudioLine           ; 30
        dey                     ;  2 32
        bne loop                ;  3 35
        vblank_lines .set vblank_lines + (n)
.endmacro

; Set band n's glyph pointers from its parameter: two vblank lines.
.macro GLYPH_POINTERS n
        AUDIO_LINE
        lda params + n          ; 3  3
        and #$0F                ; 2  5
        tay                     ; 2  7
        lda GlyphLo,y           ; 4  11 (+1 on a page crossing)
        sta glyph_ptrs + 4 * n  ; 3  15
        lda GlyphHi,y           ; 4  19
        sta glyph_ptrs + 4 * n + 1 ; 3 22
        AUDIO_LINE
        lda params + n          ; 3  3
        lsr                     ; 2  5
        lsr                     ; 2  7
        lsr                     ; 2  9
        lsr                     ; 2 11
        tay                     ; 2 13
        lda GlyphLo,y           ; 4 17
        sta glyph_ptrs + 4 * n + 2 ; 3 20
        lda GlyphHi,y           ; 4 24
        sta glyph_ptrs + 4 * n + 3 ; 3 27
.endmacro

; One parameter band: label, digits, gap. The comments count cycles from the start of
; the line; each line starts with the AUDF0 write.
.macro BAND n, digit_color
        .local label_loop, glyph_loop

        ; band start line: label colors
        sta WSYNC
        stx AUDF0               ;  3  3
        lda band_bg + n         ;  3  6
        sta COLUBK              ;  3  9  before the visible part starts (cycle 22)
        sta COLUP1              ;  3 12  hides the right half of the playfield
        lda band_label + n      ;  3 15
        sta COLUP0              ;  3 18  left playfield and player 0
        lda #SCORE_MODE         ;  2 20
        sta CTRLPF              ;  3 23  nothing drawn yet on this line
        NEXT_AUDF               ; 21 44
        ldy #LABEL_LINES - 1    ;  2 46

        ; label lines: playfield pixels 0-19, player 0 pixels 20-27, all written before
        ; they are drawn (PF0 by 22, PF1 by 28, PF2 by 38, GRP0 by 49 for x = 80)
label_loop:
        sta WSYNC
        stx AUDF0               ;  3  3
        lda LabelPF0 + LABEL_LINES * n,y ; 4 7 (+1 on a page crossing, here and below)
        sta PF0                 ;  3 10
        lda LabelPF1 + LABEL_LINES * n,y ; 4 14
        sta PF1                 ;  3 17
        lda LabelPF2 + LABEL_LINES * n,y ; 4 21
        sta PF2                 ;  3 24
        lda LabelGRP0 + LABEL_LINES * n,y ; 4 28
        sta GRP0                ;  3 31
        NEXT_AUDF               ; 21 52
        dey                     ;  2 54
        bpl label_loop          ;  3 57 (+4 worst case for page crossings: 61)

        ; first mid line: clear the label, digit colors
        sta WSYNC
        stx AUDF0               ;  3  3
        lda #0                  ;  2  5
        sta PF0                 ;  3  8
        sta PF1                 ;  3 11
        sta PF2                 ;  3 14
        sta GRP0                ;  3 17  all before the visible part (cycle 22)
        sta CTRLPF              ;  3 20
        lda #digit_color        ;  2 22
        sta COLUP0              ;  3 25
        sta COLUP1              ;  3 28
        NEXT_AUDF               ; 21 49
        .repeat MID_LINES - 1
        jsr AudioLine           ; 30
        .endrepeat
        ldy #GLYPH_LINES - 1    ;  2 32

        ; digit lines: high digit in player 1 (x = 48, drawn from cycle 38), low digit in
        ; player 0 (x = 80, drawn from cycle 49)
glyph_loop:
        sta WSYNC
        stx AUDF0               ;  3  3
        lda (glyph_ptrs + 4 * n + 2),y ; 5 8 (+1 on a page crossing, here and below)
        sta GRP1                ;  3 11
        lda (glyph_ptrs + 4 * n),y ; 5 16
        sta GRP0                ;  3 19
        NEXT_AUDF               ; 21 40
        dey                     ;  2 42
        bpl glyph_loop          ;  3 45 (+3 worst case: 48)

        ; first end line: clear the digits and the band background
        sta WSYNC
        stx AUDF0               ;  3  3
        lda #0                  ;  2  5
        sta GRP0                ;  3  8
        sta GRP1                ;  3 11
        sta COLUBK              ;  3 14
        NEXT_AUDF               ; 21 35
        .repeat END_LINES - 1
        jsr AudioLine           ; 30
        .endrepeat
.endmacro

; One label row as one register's byte. A row is LABEL_WIDTH characters, '#' for a lit
; pixel: pixels 0-3 are PF0 bits 4-7, 4-11 PF1 bits 7-0, 12-19 PF2 bits 0-7 (the
; left half of the playfield) and 20-27 GRP0 bits 7-0 (player 0, quad width, at x = 80).
LABEL_WIDTH = 28
REG_PF0 = 0
REG_PF1 = 1
REG_PF2 = 2
REG_GRP0 = 3
.macro LABEL_BYTE row, reg
        .assert .strlen(row) = LABEL_WIDTH, error, "label rows are 28 pixels"
        label_bits .set 0
        .repeat 8, b
        .if reg = REG_PF0
        .if b >= 4
        .if .strat(row, b - 4) = '#'
        label_bits .set label_bits | (1 << b)
        .endif
        .endif
        .elseif reg = REG_PF1
        .if .strat(row, 11 - b) = '#'
        label_bits .set label_bits | (1 << b)
        .endif
        .elseif reg = REG_PF2
        .if .strat(row, 12 + b) = '#'
        label_bits .set label_bits | (1 << b)
        .endif
        .else
        .if .strat(row, 27 - b) = '#'
        label_bits .set label_bits | (1 << b)
        .endif
        .endif
        .endrepeat
        .byte label_bits
.endmacro

; One band's label for one register: rows given top first, stored bottom first (the
; kernel counts Y down), each row LABEL_ROW_LINES times
.macro LABEL_BAND reg, r0, r1, r2, r3, r4
        .repeat LABEL_ROW_LINES
        LABEL_BYTE r4, reg
        .endrepeat
        .repeat LABEL_ROW_LINES
        LABEL_BYTE r3, reg
        .endrepeat
        .repeat LABEL_ROW_LINES
        LABEL_BYTE r2, reg
        .endrepeat
        .repeat LABEL_ROW_LINES
        LABEL_BYTE r1, reg
        .endrepeat
        .repeat LABEL_ROW_LINES
        LABEL_BYTE r0, reg
        .endrepeat
.endmacro

; All four labels for one register, in band order
.macro LABEL_TABLE reg
        LABEL_BAND reg, \
                "............###.#.#.##..###.", \
                "............#.#.#.#.#.#.#...", \
                "............###.#.#.#.#.#...", \
                "............#.#.#.#.#.#.#...", \
                "............#.#.###.##..###."
        LABEL_BAND reg, \
                "................###..#......", \
                "................#...##......", \
                "................##...#......", \
                "................#....#......", \
                "................#...###....."
        LABEL_BAND reg, \
                "................###.##......", \
                "................#.....#.....", \
                "................##...#......", \
                "................#...#.......", \
                "................#...###....."
        LABEL_BAND reg, \
                "....##..###.##..###.###.##..", \
                "....#.#.#...#.#..#..#.#.#.#.", \
                "....##..##..##...#..#.#.#.#.", \
                "....#...#...#.#..#..#.#.#.#.", \
                "....#...###.#.#.###.###.##.."
.endmacro

; One hex digit, rows given top first (bits 7-1; bit 0 stays clear as the gap between
; the two digits), stored bottom first, each row GLYPH_ROW_LINES times
.macro GLYPH r0, r1, r2, r3, r4, r5, r6
        .res GLYPH_ROW_LINES, r6
        .res GLYPH_ROW_LINES, r5
        .res GLYPH_ROW_LINES, r4
        .res GLYPH_ROW_LINES, r3
        .res GLYPH_ROW_LINES, r2
        .res GLYPH_ROW_LINES, r1
        .res GLYPH_ROW_LINES, r0
.endmacro

; ----------------------------------
; code

        .code

Reset:
        sei
        cld
        ldx #0
        txa
:       dex                     ; clear TIA registers and RAM, leaving SP = $FF
        txs
        pha
        bne :-

        ; position the players (no sound yet, so these lines needn't write AUDF0)
        lda #QUAD_WIDTH
        sta NUSIZ0
        sta NUSIZ1
        lda #P0_X
        ldx #0
        jsr PosObject
        lda #P1_X
        ldx #1
        jsr PosObject
        sta WSYNC
        sta HMOVE

        lda #2
        sta VBLANK
        lda #DEFAULT_AUDC
        sta audc
        sta audc_cur
        sta AUDC0
        lda #DEFAULT_F1
        sta f1
        lda #DEFAULT_F2
        sta f2
        lda #DEFAULT_PERIOD
        sta period
        lda #AUDV_VALUE
        sta AUDV0

        ; one scanline of AUDF0 = 0 to reset the divider, written on the same cycle as
        ; every other line, then start the pattern on F1 at the next line
        ldx #0
        sta WSYNC
        stx AUDF0               ; 3
        ldx f1
        lda f2
        sta audf_other
        lda period
        sta hold

; ----------------------------------
; vsync and vblank

Frame:
        vblank_lines .set 0
        AUDIO_LINE              ; line 0
        lda #2                  ; 2  2
        sta VBLANK              ; 3  5
        sta VSYNC               ; 3  8
        AUDIO_LINE              ; line 1
        AUDIO_LINE              ; line 2
        AUDIO_LINE              ; line 3
        lda #0                  ; 2  2
        sta VSYNC               ; 3  5  vsync held for lines 0-2
        .assert vblank_lines = VSYNC_LINES + 1, error, "vsync isn't 3 lines"
        vblank_lines .set 1     ; line 3 is the first vblank line

        ; read the joystick
        AUDIO_LINE
        lda SWCHA               ; 4  4
        and #$F0                ; 2  6  joystick 0
        eor #$F0                ; 2  8  1 = pressed
        sta joy                 ; 3 11
        lda joy_prev            ; 3 14
        eor #$FF                ; 2 16
        and joy                 ; 3 19
        sta joy_new             ; 3 22
        lda joy                 ; 3 25
        sta joy_prev            ; 3 28

        ; up/down: move the selection on each press
        AUDIO_LINE
        lda joy_new             ; 3  3
        and #JOY_UP             ; 2  5
        beq :+                  ; 2  7
        dec sel                 ; 5 12
:       lda joy_new             ; 3 15
        and #JOY_DOWN           ; 2 17
        beq :+                  ; 2 19
        inc sel                 ; 5 24
:       lda sel                 ; 3 27
        and #NUM_PARAMS - 1     ; 2 29
        sta sel                 ; 3 32

        ; left/right: step = the direction on a press, then again every REPEAT_RATE frames
        ; after REPEAT_DELAY frames held
        AUDIO_LINE
        lda joy                 ; 3  3
        and #JOY_LEFT | JOY_RIGHT ; 2  5
        sta step                ; 3  8
        beq @step_done          ; 2 10
        and joy_new             ; 3 13
        beq @held               ; 2 15  (3: 16)
        lda #REPEAT_DELAY       ; 2 17
        sta repeat              ; 3 20
        bne @step_done          ; 3 23  always
@held:  dec repeat              ; 5 21
        beq @rate               ; 2 23  (3: 24)
        lda #0                  ; 2 25
        sta step                ; 3 28
        beq @step_done          ; 3 31  always
@rate:  lda #REPEAT_RATE        ; 2 26
        sta repeat              ; 3 29
@step_done:

        ; clear the strip colors for the current F1/F2, and remember them
        AUDIO_LINE
        ldy f1                  ; 3  3
        lda #0                  ; 2  5
        sta colors,y            ; 5 10
        ldy f2                  ; 3 13
        sta colors,y            ; 5 18
        lda f1                  ; 3 21
        sta old_f1              ; 3 24
        lda f2                  ; 3 27
        sta old_f2              ; 3 30

        ; read the buttons: fire and Game Reset re-sync, Game Select restores defaults
        AUDIO_LINE
        ldy #0                  ; 2  2
        bit INPT4               ; 3  5
        bmi :+                  ; 2  7  fire not pressed
        ldy #BTN_SYNC           ; 2  9
:       lda SWCHB               ; 4 13
        lsr                     ; 2 15  C = Game Reset (0 = pressed)
        bcs :+                  ; 2 17
        ldy #BTN_SYNC           ; 2 19
:       lsr                     ; 2 21  C = Game Select
        bcs :+                  ; 2 23
        iny                     ; 2 25  Y |= BTN_SELECT (Y is 0 or BTN_SYNC here)
        iny                     ; 2 27
:       sty btn                 ; 3 30

        AUDIO_LINE
        lda btn_prev            ; 3  3
        eor #$FF                ; 2  5
        and btn                 ; 3  8
        sta btn_new             ; 3 11
        lda btn                 ; 3 14
        sta btn_prev            ; 3 17

        ; right: the selected value + 1, wrapping from its max to its min
        AUDIO_LINE
        lda step                ; 3  3
        and #JOY_RIGHT          ; 2  5
        beq @raise_done         ; 2  7
        ldy sel                 ; 3 10
        lda params,y            ; 4 14
        cmp ParamMax,y          ; 5 19  (with a page crossing)
        bcc @raise_inc          ; 2 21
        lda ParamMin,y          ; 5 26
        bcs @raise_store        ; 3 29  always
@raise_inc:
        adc #1                  ; 2     C is clear
@raise_store:
        sta params,y            ; 5 34
@raise_done:

        ; left: the selected value - 1, wrapping from its min to its max
        AUDIO_LINE
        lda step                ; 3  3
        and #JOY_LEFT           ; 2  5
        beq @lower_done         ; 2  7
        ldy sel                 ; 3 10
        lda params,y            ; 4 14
        cmp ParamMin,y          ; 5 19
        beq @lower_wrap         ; 2 21  (3: 22)
        sbc #1                  ; 2 23  C is set, and the value is above its min
        bcs @lower_store        ; 3 26  always
@lower_wrap:
        lda ParamMax,y          ; 5 27
@lower_store:
        sta params,y            ; 5 32
@lower_done:

        ; Game Select: defaults (the re-sync below follows)
        AUDIO_LINE
        lda btn_new             ; 3  3
        and #BTN_SELECT         ; 2  5
        beq :+                  ; 2  7
        lda #DEFAULT_AUDC       ; 2  9
        sta audc                ; 3 12
        lda #DEFAULT_F1         ; 2 14
        sta f1                  ; 3 17
        lda #DEFAULT_F2         ; 2 19
        sta f2                  ; 3 22
        lda #DEFAULT_PERIOD     ; 2 24
        sta period              ; 3 27
:

        ; AUDC0, only when it changes
        AUDIO_LINE
        lda audc                ; 3  3
        cmp audc_cur            ; 3  6
        beq :+                  ; 2  8
        sta AUDC0               ; 3 11
        sta audc_cur            ; 3 14
:

        ; a new F1 replaces the old one in X or audf_other, wherever it is in the pattern
        AUDIO_LINE
        lda f1                  ; 3  3
        cmp old_f1              ; 3  6
        beq :++                 ; 2  8
        cpx old_f1              ; 3 11
        bne :+                  ; 2 13
        tax                     ; 2 15  next line plays the new F1
        bcs :++                 ; 3 18  always (cpx was equal)
:       sta audf_other          ; 3
:

        ; likewise F2, checking audf_other first (so if F1 = F2, X stays F1)
        AUDIO_LINE
        lda f2                  ; 3  3
        cmp old_f2              ; 3  6
        beq :++                 ; 2  8
        ldy audf_other          ; 3 11
        cpy old_f2              ; 3 14
        bne :+                  ; 2 16
        sta audf_other          ; 3 19
        bcs :++                 ; 3 22  always (cpy was equal)
:       tax                     ; 2     next line plays the new F2
:

        ; re-sync: the next line writes AUDF0 = 0, and hold stays above 0 through it
        AUDIO_LINE
        lda btn_new             ; 3  3
        beq :+                  ; 2  5
        ldx #0                  ; 2  7
        lda #2                  ; 2  9
        sta hold                ; 3 12
:
        ; the line after: restart the pattern, so F1 plays from the next line for
        ; PERIOD lines
        AUDIO_LINE              ; this line writes AUDF0 = 0 on a re-sync
        lda btn_new             ; 3  3
        beq :+                  ; 2  5
        ldx f1                  ; 3  8
        lda f2                  ; 3 11
        sta audf_other          ; 3 14
        lda period              ; 3 17
        sta hold                ; 3 20
:

        ; strip colors for the new F1/F2 (F2 wins if they're equal)
        AUDIO_LINE
        ldy f1                  ; 3  3
        lda #COLOR_F1           ; 2  5
        sta colors,y            ; 5 10
        ldy f2                  ; 3 13
        lda #COLOR_F2           ; 2 15
        sta colors,y            ; 5 20

        ; band colors: highlight the selected band
        AUDIO_LINE
        lda #0                  ; 2  2
        sta band_bg + 0         ; 3  5
        sta band_bg + 1         ; 3  8
        sta band_bg + 2         ; 3 11
        sta band_bg + 3         ; 3 14
        lda #COLOR_LABEL        ; 2 16
        sta band_label + 0      ; 3 19
        sta band_label + 1      ; 3 22
        sta band_label + 2      ; 3 25
        sta band_label + 3      ; 3 28
        AUDIO_LINE
        ldy sel                 ; 3  3
        lda #COLOR_SELECTED_BG  ; 2  5
        sta band_bg,y           ; 5 10
        lda #COLOR_SELECTED     ; 2 12
        sta band_label,y        ; 5 17

        GLYPH_POINTERS PARAM_AUDC
        GLYPH_POINTERS PARAM_F1
        GLYPH_POINTERS PARAM_F2
        GLYPH_POINTERS PARAM_PERIOD

        IDLE_LINES VBLANK_LINES - vblank_lines
        .assert vblank_lines = VBLANK_LINES, error, "vblank isn't 37 lines"

; ----------------------------------
; visible

        ; top lines
        sta WSYNC
        stx AUDF0               ;  3  3
        lda #0                  ;  2  5
        sta VBLANK              ;  3  8
        NEXT_AUDF               ; 21 29
        .repeat TOP_LINES - 1
        jsr AudioLine           ; 30
        .endrepeat

        BAND PARAM_AUDC, COLOR_DIGITS
        BAND PARAM_F1, COLOR_F1
        BAND PARAM_F2, COLOR_F2
        BAND PARAM_PERIOD, COLOR_DIGITS

        ldy #STRIP_GAP_LINES
:       jsr AudioLine           ; 30
        dey                     ;  2 32
        bne :-                  ;  3 35

        ; the strip: each line's background is the color of the value written on it
        ldy #STRIP_LINES
StripLoop:
        sta WSYNC
        stx AUDF0               ;  3  3
        lda colors,x            ;  4  7
        sta COLUBK              ;  3 10  before the visible part (cycle 22)
        NEXT_AUDF               ; 21 31
        dey                     ;  2 33
        bne StripLoop           ;  3 36

        ; bottom lines
        sta WSYNC
        stx AUDF0               ;  3  3
        lda #0                  ;  2  5
        sta COLUBK              ;  3  8
        NEXT_AUDF               ; 21 29
        ldy #BOTTOM_LINES - 1   ;  2 31
:       jsr AudioLine           ; 30
        dey                     ;  2 32
        bne :-                  ;  3 35

; ----------------------------------
; overscan

        jsr AudioLine           ; 30
        lda #2                  ;  2 32
        sta VBLANK              ;  3 35
        ldy #OVERSCAN_LINES - 1 ;  2 37
:       jsr AudioLine           ; 30
        dey                     ;  2 32
        bne :-                  ;  3 35
        jmp Frame               ;  3 38 (falls in the last overscan line's work)

; One vblank/overscan scanline: write AUDF0 on the same cycle as every other line, then
; schedule the next line's value. Call with jsr starting by cycle 67 of the previous
; line; returns by cycle 30 (3 + 21 + 6). Clobbers A and the flags; Y survives.
AudioLine:
        sta WSYNC
        stx AUDF0               ;  3  3
        NEXT_AUDF               ; 21 24
        rts                     ;  6 30

; Position object X (0 = player 0, 1 = player 1) at pixel A. Takes two scanlines;
; follow with sta WSYNC / sta HMOVE. Only used at reset.
PosObject:
        sec
        sta WSYNC
:       sbc #15
        bcs :-
        eor #7
        asl
        asl
        asl
        asl
        sta HMP0,x
        sta RESP0,x
        rts

; ----------------------------------
; data

        .rodata

ParamMin:
        .byte $00, $00, $00, $01
ParamMax:
        .byte $0F, $1F, $1F, $FF

; label rows for the kernel, one table per register, LABEL_LINES bytes per band
LabelPF0:
        LABEL_TABLE REG_PF0
LabelPF1:
        LABEL_TABLE REG_PF1
LabelPF2:
        LABEL_TABLE REG_PF2
LabelGRP0:
        LABEL_TABLE REG_GRP0

; hex digits, GLYPH_LINES bytes each
Glyphs:
        GLYPH $FE, $C6, $C6, $C6, $C6, $C6, $FE ; 0
        GLYPH $38, $18, $18, $18, $18, $18, $7C ; 1
        GLYPH $FE, $06, $06, $FE, $C0, $C0, $FE ; 2
        GLYPH $FE, $06, $06, $FE, $06, $06, $FE ; 3
        GLYPH $C6, $C6, $C6, $FE, $06, $06, $06 ; 4
        GLYPH $FE, $C0, $C0, $FE, $06, $06, $FE ; 5
        GLYPH $FE, $C0, $C0, $FE, $C6, $C6, $FE ; 6
        GLYPH $FE, $06, $06, $06, $06, $06, $06 ; 7
        GLYPH $FE, $C6, $C6, $FE, $C6, $C6, $FE ; 8
        GLYPH $FE, $C6, $C6, $FE, $06, $06, $06 ; 9
        GLYPH $FE, $C6, $C6, $FE, $C6, $C6, $C6 ; A
        GLYPH $FC, $C6, $C6, $FC, $C6, $C6, $FC ; B
        GLYPH $FE, $C0, $C0, $C0, $C0, $C0, $FE ; C
        GLYPH $FC, $C6, $C6, $C6, $C6, $C6, $FC ; D
        GLYPH $FE, $C0, $C0, $FC, $C0, $C0, $FE ; E
        GLYPH $FE, $C0, $C0, $FC, $C0, $C0, $C0 ; F
GlyphLo:
        .repeat 16, i
        .byte <(Glyphs + GLYPH_LINES * i)
        .endrepeat
GlyphHi:
        .repeat 16, i
        .byte >(Glyphs + GLYPH_LINES * i)
        .endrepeat

        .segment "VECTORS"
        .word Reset             ; NMI (no pin on the 6507)
        .word Reset
        .word Reset             ; IRQ/BRK (unused)
