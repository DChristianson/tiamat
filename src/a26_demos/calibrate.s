; calibrate.s - Atari 2600 calibration ROM for the TIA sample editor (plans/tia_sample_editor_plan.md)
;
; Plays a stream of AUDV values through the TIA's volume DAC (AUDC0 = AUDC1 = 0 and AUDF0 =
; AUDF1 = 0, so each channel's output is held high and AUDV sets the level), so that a capture
; of the emulator's audio can be checked against a model: the level table, the line rate, and
; where in a scanline the emulator samples the TIA. site/js/tia-calibrate.js reads the stream
; out of this ROM, renders what the capture should be, and compares the two.
;
; Time is counted in steps of two scanlines. Each step starts with
;
;       sta WSYNC
;       stx AUDV0               ; write on cycle 2 (cycles count from 0 after WSYNC)
;       sty AUDV1               ; write on cycle 5
;
; so a step holds one (AUDV0, AUDV1) pair for its two lines, about 7.85 kHz. A frame is 131
; steps (262 lines), with VSYNC on for the 2 lines of its last step. The background shows the
; step's value (hue = AUDV1, luminance = AUDV0).
;
; ----------------------------------
; The stream
;
; The stream follows an 11-byte header, so a page can find it in the ROM and read the probe's
; parameters: "TIACAL", 1 (the format version), PROBE_FIRST_CYCLE, PROBE_STEPS, PROBE_REPEAT,
; PROBE_VALUE. Each record is 2 bytes:
;
;   n v     n = 1-127: hold v for n steps. v's low nibble goes to AUDV0, its high nibble to
;           AUDV1. With bit 7 of n set ($80 | n), the record ends a loop: after its n steps
;           the stream goes back to the loop's first record until the loop has run k times.
;   0 0     end: silence from the next step on, forever
;   0 1     probe (see below)
;   0 k     k = 2-255: loop k times over the records that follow, up to and including the
;           next record with bit 7 of n set. Loops don't nest.
;
; The first step (before the first record) is silent. A loop or probe record takes one step,
; in which AUDV0 and AUDV1 keep their values; the step after the last hold before an end is
; silent. Holds follow each other, and a loop goes back to its start, with no gap.
;
; ----------------------------------
; The probe
;
; Finds the cycles at which the emulator samples the audio output. For d = 0 to
; PROBE_STEPS - 1, PROBE_REPEAT steps each:
;
;   line 1: AUDV0 = PROBE_VALUE written on cycle PROBE_FIRST_CYCLE + d
;   line 2: AUDV0 = 0 written on cycle 2
;
; with AUDV1 = 0 throughout, and AUDV0 = 0 before the first step. A sample taken after the
; line-1 write hears PROBE_VALUE; one taken before it hears 0. After the probe comes one silent
; step, then the next record.
;
; The cycle of the write is set by a clockslide: a run of $C9 bytes (cmp #$C9, 2 cycles)
; ending in $C5 $EA (cmp $EA, 3 cycles). Jumping in d bytes before the $C5 takes d + 3 cycles,
; whether d is odd or even.
;
; Built with ca65/ld65 (see a26_ca65.cfg). Plain 4K; NTSC and PAL60 builds are the same.

        .include "atari2600.inc"

; ----------------------------------
; constants

FRAME_STEPS = 131               ; 262 lines

CMD_END = 0
CMD_PROBE = 1
LOOP_TAIL = $80                 ; on n: the last record of a loop

PROBE_VALUE = 15
PROBE_REPEAT = 4                ; steps per write cycle
PROBE_STEPS = 56                ; write cycles d = 0..55
PROBE_FIRST_CYCLE = 10          ; the write cycle for d = 0 (see ProbeStep)

; ----------------------------------
; vars

        .zeropage

ptr:            .res 2          ; the next record
run:            .res 1          ; steps left in this record
tail:           .res 1          ; bit 7: this record ends a loop
cur:            .res 1          ; this step's value (AUDV1 << 4 | AUDV0)
loop_ptr:       .res 2          ; the loop's first record
loop_count:     .res 1          ; passes left in the loop
frame_step:     .res 1          ; steps left in the frame, FRAME_STEPS - 1 down to 0
vs1:            .res 1          ; probe: VSYNC for the next step
probe_ptr:      .res 2          ; probe: where to jump into the clockslide
probe_left:     .res 1          ; probe: steps left at this write cycle

; ----------------------------------
; stream macros (see "The stream" above)

.macro HOLD steps, v0, v1
        .assert steps >= 1 && steps <= 127, error, "a hold is 1 to 127 steps"
        .assert v0 <= 15 && v1 <= 15, error, "AUDV is 0 to 15"
        .byte steps, (v1 << 4) | v0
.endmacro

; the last record of a loop
.macro HOLD_TAIL steps, v0, v1
        .assert steps >= 1 && steps <= 127, error, "a hold is 1 to 127 steps"
        .assert v0 <= 15 && v1 <= 15, error, "AUDV is 0 to 15"
        .byte LOOP_TAIL | steps, (v1 << 4) | v0
.endmacro

.macro LOOP k
        .assert k >= 2 && k <= 255, error, "a loop runs 2 to 255 times"
        .byte 0, k
.endmacro

.macro PROBE
        .byte 0, CMD_PROBE
.endmacro

.macro END
        .byte 0, CMD_END
.endmacro

; a full-scale pulse on both channels, to find in the capture, with silence on both sides
.macro MARKER
        HOLD 60, 0, 0
        HOLD 4, 15, 15
        HOLD 60, 0, 0
.endmacro

; a two-channel level v (0-30): AUDV0 = ceil(v / 2), AUDV1 = floor(v / 2)
.macro HOLD2 steps, v
        HOLD steps, (v + 1) / 2, v / 2
.endmacro

; ----------------------------------
; code

        .code

Reset:
        sei
        cld
        ; Clear RAM and the TIA registers (AUDC, AUDF and AUDV are all 0), but not RSYNC.
        ; 6502.ts runs its audio clock apart from the line counter, and RSYNC moves only
        ; the line counter, so after an RSYNC write the emulator samples the audio at other
        ; cycles of the line than it otherwise would (and than the console would, where
        ; the audio clock comes from the line counter). The usual clear loop, which stores
        ; to every address from $FF down, writes RSYNC ($03 and its mirror $43).
        ldx #$FF
        txs
        lda #0
:       sta $00,x               ; RAM, $FF-$80
        dex
        bmi :-
        ldx #$3F
:       sta $00,x               ; TIA, $3F-$04
        dex
        cpx #RSYNC
        bne :-
        sta VSYNC
        sta VBLANK

        lda #<Stream
        sta ptr
        lda #>Stream
        sta ptr+1
        lda #FRAME_STEPS - 1
        sta frame_step
        lda #1                  ; the first step is silent, and fetches the first record
        sta run
        ldx #0
        ldy #0
        ; fall through

; One step of the stream. X = AUDV0, Y = AUDV1 (in the low nibble; the high one is ignored).
; The comments count cycles from WSYNC.
Step:
        sta WSYNC               ; line 1
        stx AUDV0               ;  3  3
        sty AUDV1               ;  3  6
        ldx frame_step          ;  3  9
        lda Vsync,x             ;  4 13
        sta VSYNC               ;  3 16
        dex                     ;  2 18
        bpl :+                  ;  3 21 (2 20)
        ldx #FRAME_STEPS - 1    ;  2 22
:       stx frame_step          ;  3 25
        lda cur                 ;  3 28
        sta COLUBK              ;  3 31
        dec run                 ;  5 36
        bne Hold                ;  3 39 (2 38)
        bit tail                ;  3 41
        bpl Fetch               ;  3 44 (2 43)
        dec loop_count          ;  5 48
        beq Fetch               ;  3 51 (2 50)
        lda loop_ptr            ;  3 53  back to the loop's start
        sta ptr                 ;  3 56
        lda loop_ptr+1          ;  3 59
        sta ptr+1               ;  3 62

Fetch:
        sta WSYNC               ; line 2: read the next record
        ldy #0                  ;  2  2
        lda (ptr),y             ;  5  7  n
        beq Command             ;  2  9
        asl                     ;  2 11
        ror tail                ;  5 16  bit 7 = LOOP_TAIL
        lsr                     ;  2 18
        sta run                 ;  3 21
        iny                     ;  2 23
        lda (ptr),y             ;  5 28  v
        sta cur                 ;  3 31
        tax                     ;  2 33  AUDV0 ignores the high nibble
        lda HighNibble,x        ;  4 37
        tay                     ;  2 39
        lda ptr                 ;  3 42
        clc                     ;  2 44
        adc #2                  ;  2 46
        sta ptr                 ;  3 49
        bcc Step                ;  3 52 (2 51)
        inc ptr+1               ;  5 56
        jmp Step                ;  3 59

Hold:
        ldx cur                 ;  3 42
        sta WSYNC               ; line 2: nothing to do
        jmp Step

; A command record, from Fetch: A = 0, Y = 0, at cycle 10 of line 2
Command:
        iny                     ;  2 12
        lda (ptr),y             ;  5 17
        beq End                 ;  2 19
        cmp #CMD_PROBE          ;  2 21
        beq Probe               ;  2 23 (3 24)
        sta loop_count          ;  3 26  a loop
        lda ptr                 ;  3 29
        clc                     ;  2 31
        adc #2                  ;  2 33
        sta ptr                 ;  3 36
        sta loop_ptr            ;  3 39
        lda ptr+1               ;  3 42
        adc #0                  ;  2 44
        sta ptr+1               ;  3 47
        sta loop_ptr+1          ;  3 50
CommandStep:                    ; hold this step, then fetch the next record
        inc run                 ;  5 55  run was 0
        lsr tail                ;  5 60  no loop ends here
        ldx cur                 ;  3 63
        ldy HighNibble,x        ;  4 67
        jmp Step                ;  3 70  Step's WSYNC write lands on cycle 72

End:                            ; silence from the next step on; ptr stays on this record
        lda #0                  ;  2 22
        sta cur                 ;  3 25
        beq CommandStep         ;  3 28  always

Probe:
        lda ptr                 ;  3 27
        clc                     ;  2 29
        adc #2                  ;  2 31
        sta ptr                 ;  3 34
        bcc ProbeInit           ;  3 37 (2 36)
        inc ptr+1               ;  5 41

; The command's step: AUDV0 and AUDV1 keep their values
ProbeInit:
        sta WSYNC               ; line 1
        ldx frame_step          ;  3  3
        lda Vsync,x             ;  4  7
        sta VSYNC               ;  3 10
        dex                     ;  2 12
        bpl :+                  ;  3 15 (2 14)
        ldx #FRAME_STEPS - 1    ;  2 16
:       lda Vsync,x             ;  4 20  the first probe step's VSYNC
        sta vs1                 ;  3 23
        dex                     ;  2 25
        bpl :+                  ;  3 28 (2 27)
        ldx #FRAME_STEPS - 1    ;  2 29
:       stx frame_step          ;  3 32  the step after it
        lda #<SlideEnd          ;  2 34
        sta probe_ptr           ;  3 37
        lda #>SlideEnd          ;  2 39
        sta probe_ptr+1         ;  3 42
        lda #PROBE_REPEAT       ;  2 44
        sta probe_left          ;  3 47
        lsr tail                ;  5 52
        lda #$34                ;  2 54  red while probing
        sta COLUBK              ;  3 57
        ldx #PROBE_VALUE        ;  2 59
        ldy #0                  ;  2 61
        sta WSYNC               ; line 2
        jmp ProbeStep

        .assert PROBE_FIRST_CYCLE + PROBE_STEPS - 1 + 9 <= 75, error, "the last probe write runs past its line"

; ----------------------------------
; data

        .segment "AUDIO_DATA"   ; page-aligned: the tables cross no pages

HighNibble:
        .repeat 256, i
        .byte i >> 4
        .endrepeat

Vsync:                          ; by frame_step: VSYNC on in the last step of the frame
        .byte 2
        .res FRAME_STEPS - 1, 0

; The probe's kernel lives here, after the tables, so that its clockslide stays in one page.
; One probe step. X = PROBE_VALUE, Y = 0, vs1 = this step's VSYNC, frame_step = the next
; step's.
ProbeStep:
        sta WSYNC               ; line 1
        jmp (probe_ptr)         ;  5  5
SlideStart:
        .res PROBE_STEPS - 1, $C9 ; d + 3 cycles: 8 + d
SlideEnd:
        .byte $C5, $EA
        stx AUDV0               ;  3 11 + d  write on cycle 10 + d (PROBE_FIRST_CYCLE + d)
        lda vs1                 ;  3 14 + d
        sta VSYNC               ;  3 17 + d
        sta WSYNC               ; line 2: its write lands on cycle 19 + d <= 74
        sty AUDV0               ;  3  3
        sty AUDV1               ;  3  6
        ldx frame_step          ;  3  9
        lda Vsync,x             ;  4 13
        sta vs1                 ;  3 16
        dex                     ;  2 18
        bpl :+                  ;  3 21 (2 20)
        ldx #FRAME_STEPS - 1    ;  2 22
:       stx frame_step          ;  3 25
        ldx #PROBE_VALUE        ;  2 27
        dec probe_left          ;  5 32
        bne ProbeStep           ;  3 35 (2 34)
        lda #PROBE_REPEAT       ;  2 36
        sta probe_left          ;  3 39
        dec probe_ptr           ;  5 44  one cycle later
        lda probe_ptr           ;  3 47
        cmp #<(SlideEnd - PROBE_STEPS) ; 2 49
        bne ProbeStep           ;  3 52 (2 51)
        lda #0                  ;  2 53  done: one silent step, then the next record
        sta cur                 ;  3 56
        tax                     ;  2 58
        tay                     ;  2 60
        lda #1                  ;  2 62
        sta run                 ;  3 65
        jmp Step                ;  3 68

        .assert >SlideStart = >(SlideEnd + 1), error, "the clockslide crosses a page"

        .rodata

        .byte "TIACAL", 1       ; the stream's signature and format version
        .byte PROBE_FIRST_CYCLE, PROBE_STEPS, PROBE_REPEAT, PROBE_VALUE
Stream:
        HOLD 60, 0, 0           ; let the channels settle
        MARKER

        ; one-channel staircases: AUDV0 0-15, then AUDV1 0-15
        .repeat 16, v
        HOLD 120, v, 0
        .endrepeat
        HOLD 60, 0, 0
        .repeat 16, v
        HOLD 120, 0, v
        .endrepeat
        HOLD 60, 0, 0

        ; two-channel staircase: 0-30
        .repeat 31, v
        HOLD2 120, v
        .endrepeat
        MARKER

        ; a square wave on AUDV0, 0/15, 16 lines a period (981 Hz), 255 periods
        LOOP 255
        HOLD 4, 15, 0
        HOLD_TAIL 4, 0, 0
        HOLD 60, 0, 0

        ; a one-channel sine, 32 lines a period (491 Hz), 128 periods
        LOOP 128
        HOLD 1, 8, 0
        HOLD 1, 10, 0
        HOLD 1, 13, 0
        HOLD 1, 14, 0
        HOLD 1, 15, 0
        HOLD 1, 14, 0
        HOLD 1, 13, 0
        HOLD 1, 10, 0
        HOLD 1, 8, 0
        HOLD 1, 5, 0
        HOLD 1, 2, 0
        HOLD 1, 1, 0
        HOLD 1, 0, 0
        HOLD 1, 1, 0
        HOLD 1, 2, 0
        HOLD_TAIL 1, 5, 0
        HOLD 60, 0, 0

        ; a two-channel sine, levels 0-30
        LOOP 128
        HOLD2 1, 15
        HOLD2 1, 21
        HOLD2 1, 26
        HOLD2 1, 29
        HOLD2 1, 30
        HOLD2 1, 29
        HOLD2 1, 26
        HOLD2 1, 21
        HOLD2 1, 15
        HOLD2 1, 9
        HOLD2 1, 4
        HOLD2 1, 1
        HOLD2 1, 0
        HOLD2 1, 1
        HOLD2 1, 4
        HOLD_TAIL 1, 5, 4       ; 9
        MARKER

        PROBE
        MARKER
        END

        .segment "VECTORS"
        .word Reset             ; NMI
        .word Reset             ; RESET
        .word Reset             ; IRQ
