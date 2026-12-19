; samplay.s - Atari 2600 sample player for the TIA sample editor (plans/tia_sample_editor_plan.md, step 4)
;
; Plays a conversion made by site/js/tia-sample.js: 4-bit PCM through the TIA's volume DAC (AUDC0 =
; AUDC1 = AUDF0 = AUDF1 = 0, so each channel's output is held high and AUDV sets the level). This ROM is
; a template: one 4K bank, the player at the top and an empty data area below it. The page
; (TiaSample.buildRom) copies the conversion's bytes into the data area, fills in the header and, for
; more data, repeats the bank: twice for F8 (8K), four times for F6 (16K). Every bank holds the same
; player at the same addresses, so after a bank switch the next instruction comes from the next bank.
;
; ----------------------------------
; Timing
;
; Every scanline starts with
;
;       sta WSYNC
;       stx AUDV0               ; write on cycle 2 (cycles count from 0 after WSYNC)
;       lda v1
;       sta AUDV1               ; write on cycle 8
;
; so both writes come before the line's first audio sample (Stellerator hears a write on cycle 11 or
; earlier there), and a value holds for whole lines. Lines go in pairs, A and B. A frame is a number
; of pairs (131 for 262 lines, 156 for 312) with VSYNC on for the 2 lines of its last pair. The frame's
; bookkeeping is done on A lines and page and bank changes on B lines, so their slow paths never meet on
; one line. The comments count cycles to the worst case; every line must leave its next sta WSYNC
; starting by cycle 73.
;
; Four kernels, chosen by the header's kernel byte:
;
;   0  K1B   1 line a write, a byte a write (one channel, one value a byte; or two channels, AUDV0 =
;            the low nibble, AUDV1 = the high one). Each line reads the byte for the next.
;   1  K1N   1 line a write, two writes a byte (one channel, low nibble first). A reads a byte, whose
;            low nibble is written on B; B shifts it down for the next A.
;   2  KNB   2u lines a write (u = the header's units: 1, 2 or 4), a byte a write. A counts the pairs
;            and every u pairs goes to the B line that reads the byte for the next A.
;   3  KNN   the same, two writes a byte.
;   4  K2N   two writes a line, a byte a line (one channel): the low nibble on cycle 2, the high one on
;            cycle 15, between Stellerator's sample points (it hears a write on cycle 11 or earlier
;            with a line's first sample, on cycle 48 or earlier with its second) and before cycle 27,
;            where the console's second audio tick is believed to be. AUDV1 stays 0.
;
; A value read on one line is written at the next line's start, so the first value plays 1 line (K1B,
; K1N, K2N) or 2 lines (KNB, KNN) after the kernel's first line, which follows the gap's last.
;
; ----------------------------------
; Sequence
;
; After reset, in pairs of lines: LEAD_UNITS of silence; MARKER_UNITS at AUDV0 = AUDV1 = 15 if the
; header's marker flag is set (else silence, so the timing is the same); GAP_UNITS of silence; the
; sample. After its last value, silence: GAP_UNITS and the sample again if the loop flag is set, else
; for ever.
;
; The data ends before the byte at (end_bank, end_hi, end_lo), where end_bank is the bank's hotspot's
; low byte; an end on a bank boundary is the next bank's first byte. For K1B, KNB and K2N the page pads the data to an even number of bytes, so the
; end is never found on a line that changes pages.
;
; Never writes RSYNC (see calibrate.s): in 6502.ts that moves the audio sample points.
;
; ----------------------------------
; The codec player
;
; Built with CODEC_PLAYER defined (ca65 -D CODEC_PLAYER, a26_samcodec.cfg) this is samcodec, the player for
; the compressed codecs of the plan's section 11: the same sequence, with the data at $F000-$FBFF (3,072 bytes
; a bank), the codec's 256-byte table at $FC00 in every bank, and in place of the PCM kernels one generic
; kernel per code width. X is the decoder's state, whose low nibble is the level, so `stx AUDV0` writes it as
; it is (AUDV ignores the high bits); each code read moves it:
;
;       X = Table[code << 6 | X]        (2-bit codes; the codes of a byte from its top bits down)
;
;   5  KC2   2-bit codes, 2u lines a write. Its A line decodes and its B line, every fourth, reads a byte.
;   6  KC1   1-bit codes (X = Table[code << 7 | X]), the same, reading every eighth.
;
; The decoder starts at the header's start state (its level is 0, so the silence before the sample stays
; silent), and the first value plays 1 line after the kernel's first. The data is an even number of bytes.
;
; ----------------------------------
; The synth player
;
; Built with SYNTH_PLAYER defined (a26_samsynth.cfg: data at $F000-$FBFF) this is samsynth, the player for resynthesis (the plan's
; step 7): the data is the TIA's own tone registers, not levels. Every `units` pairs of lines (2 or more) it
; reads an update of 4 bytes:
;
;       AUDV0 << 4 | AUDC0,  AUDF0,  AUDV1 << 4 | AUDC1,  AUDF1
;
;   7  KS    its A line counts the pairs and the updates; the B line of an update's first pair writes
;            channel 0, and the B line of its second pair channel 1, each at fixed cycles: AUDC on cycle 7,
;            AUDV on 18, AUDF on 28 (between the TIA's audio ticks at color clocks 9, 37 and 81, so the
;            model in tia-sample.js knows which tick sees each write). Lines that vary in length write
;            nothing, except the end, whose AUDV writes come on cycle 33 or 40, both between clocks 81 and
;            149. Its lines don't write AUDV from X.
;
;   8  KF    finer pitch (TIunA's, the plan's section 4C): the AUDF byte's top 3 bits are a fraction, in
;            eighths, and the channel plays a mean period of AUDF + 1 + fraction/8 divider ticks. Each
;            channel is serviced every second line: channel 0 at the A line's start, channel 1 at the B
;            line's, AUDF written on cycle 5 every time. A service holds a value N for N + 1 services, which
;            is 4 (N + 1) ticks, 4 whole periods, so every write lands at the same point of a period; when
;            a hold ends, the fraction is added to an 8-bit accumulator and the next hold is N, or N + 1 on
;            a carry. The service takes 30 cycles either way, so every line keeps its writes on fixed cycles.
;            An update is read over the B lines of 6 pairs, a step a line (see KF_S0), so it comes every 8
;            pairs or more; a new AUDF takes over when the hold playing ends.
;
; The header's count is the number of updates. At the end AUDV0 = AUDV1 = 0, and AUDC and AUDF go back to
; 0, so in the gap before the next start the channels' counters settle to the same state every time.
;
; ----------------------------------
; The mixed player
;
; Built with MIX_PLAYER defined (a26_samplay.cfg: data at $F000-$FCFF, as the PCM player's) this is sammix, the
; player for a mixed conversion (the plan's section 12, "The mixed player"): channel 0 plays the TIA's tones from
; an update every `units` pairs of lines (4 to 254, even), channel 1 a sample, 4-bit PCM through AUDV1 (AUDC1 =
; AUDF1 = 0), a value every pair of lines. An update is 2 bytes, AUDV0 << 4 | AUDC0 and AUDF0; the values go two
; a byte, the first in the low nibble. The data interleaves them in the order the kernel reads them, a byte on
; each B line that needs one (see KM_S0):
;
;       CV0 F0 P(0,0)   then for every update k:   CV(k+1) P(k,1) F(k+1) P(k,2) .. P(k,u/2-1) P(k+1,0)
;
; where P(k,i) is the byte of the update's pairs 2i and 2i + 1, and the reads past the last update are 0.
;
;   9  KM    every line writes AUDV1 on cycle 5; the A line of an update's first pair writes channel 0's AUDC on
;            cycle 11, AUDV on 22 and AUDF on 28, from bytes read before (the same ticks as KS's). The B lines
;            read; the A line of the second pair counts the updates.
;
; The header's count is the number of updates. At the end AUDV0 = AUDV1 = 0, and AUDC0 and AUDF0 go back to 0.
;
; Built with ca65/ld65 (a26_samplay.cfg, a26_samcodec.cfg for the codec player, a26_samsynth.cfg for the synth
; player, a26_samplay.cfg again for the mixed player).

        .include "atari2600.inc"

; ----------------------------------
; constants

FORMAT_VERSION = 4
LEAD_UNITS = 60
MARKER_UNITS = 4
GAP_UNITS = 60

FLAG_MARKER = 1
FLAG_LOOP = 2

DATA_START_HI = $F0
.ifdef CODEC_PLAYER
DATA_END_HI = $FC               ; the table's page: data is $F000-$FBFF, 3,072 bytes a bank
TABLE_HI = $FC
KERNEL_FIRST = 5                ; the header's number for the first of this player's kernels
.elseif .defined(SYNTH_PLAYER)
DATA_END_HI = $FC               ; data is $F000-$FBFF, 3,072 bytes a bank: 768 updates (a26_samsynth.cfg)
TABLE_HI = 0
KERNEL_FIRST = 7
.elseif .defined(MIX_PLAYER)
DATA_END_HI = $FD               ; data is $F000-$FCFF, 3,328 bytes a bank (a26_samplay.cfg)
TABLE_HI = 0
KERNEL_FIRST = 9
.else
DATA_END_HI = $FD               ; the player's first page: data is $F000-$FCFF, 3,328 bytes a bank
TABLE_HI = 0                    ; no table
KERNEL_FIRST = 0
.endif

; ----------------------------------
; vars

        .zeropage

ptr:            .res 2          ; the data page: ptr = 0, ptr+1 = its high byte; Y indexes it
v1:             .res 1          ; AUDV1 for the next line (X holds AUDV0's)
hi:             .res 1          ; K2N: the second write of the next line
units:          .res 1          ; pairs left in the frame, frame_units down to 1
frame_units:    .res 1          ; the header's
hold_left:      .res 1          ; pairs left in a hold
next_vec:       .res 2          ; where a hold goes when it ends
wait:           .res 1          ; KNB, KNN: pairs until the next read
fetch_vec:      .res 2          ; KNB, KNN: the B line that reads
kernel_a:       .res 2          ; the kernel's A line
hot:            .res 2          ; the playing bank's hotspot ($FFF6-$FFF9), or $FF00 + the bank on 4K, for
                                ; lda (hot),y with Y = 0; its low byte stands for the bank
end_lo:         .res 1          ; copies of the header's end
end_hi:         .res 1
end_bank:       .res 1
bits:           .res 1          ; codecs: the byte being decoded, its next code in the top bits
left:           .res 1          ; codecs: codes left in it
cnt_lo:         .res 1          ; synth: updates left
cnt_hi:         .res 1
units1:         .res 1          ; synth: pairs to wait after an update's steps: the header's units - 1 (KS),
                                ; units - 6 (KF)
units2:         .res 1          ; KF: the same after a bank change, which takes a step more
; KF: per channel (0, 1): the AUDF its next service writes, services left in the hold, the accumulator, and
; the update's AUDF and fraction (the fraction << 5, as in the data)
kf_f:           .res 2
kf_cnt:         .res 2
kf_acc:         .res 2
kf_n:           .res 2
kf_fr:          .res 2
bstep:          .res 2          ; KF: the B line's step
per_byte:       .res 1          ; codecs: codes a byte, the kernel's
c0:             .res 1          ; KM: the next update's AUDV0 << 4 | AUDC0 and AUDF0
f0:             .res 1
more:           .res 1          ; KM: 0 on the last update
mleft:          .res 1          ; KM: the header's units / 2 - 2, the bytes of an update read by KM_SP
s2next:         .res 1          ; KM: the step after S2, KM_SP or (with units 4) KM_SL

; ----------------------------------
; the header: the page finds the player by it, and writes the fields marked [page] in every bank

        .segment "HEADER"

Header:
        .byte "TIAPLY", FORMAT_VERSION
HdrDataStart:   .byte DATA_START_HI
HdrDataEnd:     .byte DATA_END_HI
HdrHotspot:     .byte 0         ; [page] the first hotspot's low byte: $F6 (F6), $F8 (F8), 0 (4K)
HdrKernel:      .byte KERNEL_FIRST ; [page] 0 K1B, 1 K1N, 2 KNB, 3 KNN, 4 K2N; codec player: 5 KC2, 6 KC1;
                                ; synth player: 7 KS, 8 KF; mixed player: 9 KM
HdrUnits:       .byte 1         ; [page] KNB, KNN: pairs of lines a write
HdrFrameUnits:  .byte 131       ; [page] pairs of lines a frame: 131 (262 lines) or 156 (312)
HdrEndBank:     .byte 0         ; [page] the end's bank, as its hotspot's low byte (the first's + the bank)
HdrEndHi:       .byte DATA_START_HI ; [page]
HdrEndLo:       .byte 0         ; [page]
HdrFlags:       .byte 0         ; [page] FLAG_MARKER | FLAG_LOOP
HdrLead:        .byte LEAD_UNITS
HdrMarker:      .byte MARKER_UNITS
HdrGap:         .byte GAP_UNITS
HdrTable:       .byte TABLE_HI  ; the codec table's page, or 0
HdrStart:       .byte 0         ; [page] the codec's start state (its level is 0); 0 for PCM
HdrCountLo:     .byte 0         ; [page] the synth and mixed players: updates
HdrCountHi:     .byte 0         ; [page]

; ----------------------------------
; macros

; the start of every line: see "Timing". 9 cycles.
.macro LINE
        sta WSYNC
        stx AUDV0               ;  3  write on cycle 2
        lda v1                  ;  3
        sta AUDV1               ;  3  write on cycle 8
.endmacro

; A lines: count the frame's pairs, frame_units down to 1; on the pair that wraps, VSYNC is on for both
; lines. 13 cycles, 20 when it wraps.
.macro FRAME
        .local normal
        lda #0                  ;  2
        dec units               ;  5
        bne normal              ;  3 (2)
        lda frame_units         ;  3
        sta units               ;  3
        lda #2                  ;  2
normal: sta VSYNC               ;  3
.endmacro

; before reading: the end? 6 cycles; up to 22 when it is not (the low byte or the page matches), 24 to
; `done`. (A taken branch that crosses a page adds a cycle.)
.macro CHECK_END done
        .local go_on
        cpy end_lo              ;  3
        bne go_on               ;  3 (2)
        lda ptr+1               ;  3
        cmp end_hi              ;  3
        bne go_on               ;  3 (2)
        lda hot                 ;  3
        cmp end_bank            ;  3
        bne go_on               ;  3 (2)
        jmp done                ;  3
go_on:
.endmacro

; after Y wrapped to 0: the next page, or the next bank's first. 13 cycles, 27 for a bank.
.macro NEXT_PAGE
        .local same_bank
        inc ptr+1               ;  5
        lda ptr+1               ;  3
        cmp #DATA_END_HI        ;  2
        bne same_bank           ;  3 (2)
        inc hot                 ;  5   the next bank's hotspot
        lda (hot),y             ;  5   Y = 0. The switch: the next instruction comes from the next bank
        lda #DATA_START_HI      ;  2
        sta ptr+1               ;  3
same_bank:
.endmacro

; X = the byte (AUDV0 takes its low nibble), v1 = its high nibble. 18 cycles.
.macro READ_BYTE
        lda (ptr),y             ;  5
        tax                     ;  2
        lsr                     ;  2
        lsr                     ;  2
        lsr                     ;  2
        lsr                     ;  2
        sta v1                  ;  3
.endmacro

; ----------------------------------
; code

        .code

Reset:
        sei
        cld
        ; clear RAM and the TIA registers, but not RSYNC (see calibrate.s)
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

        ; bank 0 (on 4K, hot = $FF00: reading it changes nothing)
        lda HdrHotspot
        sta hot
        lda #$FF
        sta hot+1
        ldy #0
        lda (hot),y
        lda HdrEndLo
        sta end_lo
        lda HdrEndHi
        sta end_hi
        lda HdrEndBank
        sta end_bank
        lda HdrFrameUnits
        sta frame_units
        sta units
        ldx HdrKernel
        lda KernelLo-KERNEL_FIRST,x
        sta kernel_a
        lda KernelHi-KERNEL_FIRST,x
        sta kernel_a+1
.ifdef CODEC_PLAYER
        lda PerByte-KERNEL_FIRST,x
        sta per_byte
.elseif .defined(SYNTH_PLAYER)
        lda HdrUnits
        sec
        sbc UnitsOff-KERNEL_FIRST,x
        sta units1
        sbc #1
        sta units2
        lda #<KF_Idle           ; KF's state is 0 (RAM was cleared), and KF_End3 leaves it so
        sta bstep
        lda #>KF_Idle
        sta bstep+1
.elseif .defined(MIX_PLAYER)
        jsr KM_Init             ; (there, so the sequence's steps below share a page)
.else
        lda FetchLo,x
        sta fetch_vec
        lda FetchHi,x
        sta fetch_vec+1
.endif
        lda HdrLead
        sta hold_left
        lda #<MarkerStart
        sta next_vec
        lda #>MarkerStart
        sta next_vec+1
        ldx #0
        stx v1
        jmp HoldA


; ----------------------------------
; holds: X and v1 for hold_left pairs of lines (0 = 256), then next_vec, on a B line

HoldA:
        LINE                    ;  9
        FRAME                   ; 29
HoldB:
        LINE                    ;  9
        dec hold_left           ; 14
        bne HoldA               ; 16
        jmp (next_vec)          ; 21

; the steps of the sequence: each starts on a B line at cycle 21 and sets the next hold

MarkerStart:
        ldx #0                  ; 23
        lda HdrFlags            ; 27
        lsr                     ; 29   C = the marker flag
        bcc :+                  ; 32 (31)
        ldx #15                 ; 33
:       stx v1                  ; 36
        lda HdrMarker           ; 40
        sta hold_left           ; 43
        lda #<GapStart          ; 45
        sta next_vec            ; 48
        jmp HoldA               ; 51

; X = the codec's start state (level 0, silent; 0 for PCM), so the decoder starts there
GapStart:
        ldx HdrStart            ; 25
        stx v1                  ; 28   AUDV1 = its low nibble, 0
        lda HdrGap              ; 32
        sta hold_left           ; 35
        lda #<PlayStart         ; 37
        sta next_vec            ; 40
.ifdef CODEC_PLAYER
        lda per_byte            ; 43   codes left in the first byte
        sta left                ; 46
.endif
.if .defined(SYNTH_PLAYER) .or .defined(MIX_PLAYER)
        lda HdrCountLo          ; 44
        sta cnt_lo              ; 47
        lda HdrCountHi          ; 51
        sta cnt_hi              ; 54
.endif
        jmp HoldA               ; 43 (49; 57)

; the sample, from bank 0's first byte; its kernel starts on the next line
PlayStart:
        lda HdrHotspot          ; 25
        sta hot                 ; 28
        ldy #0                  ; 30
        lda (hot),y             ; 35   bank 0
        lda #DATA_START_HI      ; 37
        sta ptr+1               ; 40
        lda #1                  ; 42
        sta wait                ; 45
        sta hold_left           ; 48   for the hold after the end
        lda #<AfterStart        ; 50
        sta next_vec            ; 53
        jmp (kernel_a)          ; 58

; silence after the sample: GAP_UNITS and again, or for ever
AfterStart:
        lda HdrFlags            ; 25
        and #FLAG_LOOP          ; 27
        beq :+                  ; 30 (29)
        lda HdrGap              ; 33
        sta hold_left           ; 36
        lda #<PlayStart         ; 38
        sta next_vec            ; 41
        ldx HdrStart            ; 45   as GapStart: the decoder starts again (silent)
.ifdef CODEC_PLAYER
        lda per_byte            ; 48
        sta left                ; 51
.endif
.if .defined(SYNTH_PLAYER) .or .defined(MIX_PLAYER)
        lda HdrCountLo          ; 49
        sta cnt_lo              ; 52
        lda HdrCountHi          ; 56
        sta cnt_hi              ; 59
.endif
        jmp HoldA               ; 48 (54; 62)
:       lda #0                  ; 31   256 pairs, then here again
        sta hold_left           ; 34
        jmp HoldA               ; 37

        .assert >MarkerStart = >AfterStart && >GapStart = >AfterStart && >PlayStart = >AfterStart, error, "the sequence steps must share a page (next_vec's high byte is set once)"

; the sample's end: silence from the next line, for the one pair PlayStart set, then AfterStart.
; From an A line (K1B, K1N) the next line is a B line.
EndOnA:
        ldx #0                  ; +2
        stx v1                  ; +5
        stx hi                  ; +8
        jmp HoldB               ; +11
EndOnB:
        ldx #0
        stx v1
        stx hi
        jmp HoldA

; the kernels' first lines, by the header's kernel number (after the sequence, which must share a page)
.ifdef CODEC_PLAYER
KernelLo: .byte <KC2_Start, <KC1_Start
KernelHi: .byte >KC2_Start, >KC1_Start
PerByte:  .byte 4, 8            ; codes a byte
.elseif .defined(SYNTH_PLAYER)
KernelLo: .byte <KS_A, <KF_A
KernelHi: .byte >KS_A, >KF_A
UnitsOff: .byte 1, 6            ; pairs of an update that aren't waits
.elseif .defined(MIX_PLAYER)
KernelLo: .byte <KM_Start
KernelHi: .byte >KM_Start
.else
KernelLo: .byte <K1B_A, <K1N_A, <KN_A, <KN_A, <K2N_A
KernelHi: .byte >K1B_A, >K1N_A, >KN_A, >KN_A, >K2N_A
FetchLo:  .byte <KN_A, <KN_A, <KNB_B, <KNN_BLow, <KN_A
FetchHi:  .byte >KN_A, >KN_A, >KNB_B, >KNN_BLow, >KN_A
.endif

.if .defined(SYNTH_PLAYER)

; ----------------------------------
; KS: an update of the tone registers every `units` pairs (see "The synth player"). The A line that
; finds the count down to 0 ends the sample.

KS_A:
        sta WSYNC
        FRAME                   ; 20 (13)
        dec wait                ; 25
        bne KS_Hold             ; 27 (28)
        lda cnt_lo              ; 30
        ora cnt_hi              ; 33
        beq KS_End              ; 35 (36)
        lda cnt_lo              ; 38
        bne :+                  ; 41 (40)
        dec cnt_hi              ; 45
:       dec cnt_lo              ; 50
        jmp KS_B0               ; 53
KS_Hold:
        sta WSYNC
        jmp KS_A                ;  3

; the end, from KS_A's cycle 36 (or 29 without the frame's slow path): silence, then the counters settle
KS_End:
        lda #0                  ; 38
        sta AUDV0               ; 41   write on cycle 40 (33)
        sta AUDV1               ; 44   write on cycle 43 (36)
        sta AUDC0
        sta AUDC1
        sta AUDF0
        sta AUDF1
        jmp EndOnA

KS_B0:
        sta WSYNC
        lda (ptr),y             ;  5
        sta AUDC0               ;  8   write on cycle 7
        lsr                     ; 10
        lsr                     ; 12
        lsr                     ; 14
        lsr                     ; 16
        sta AUDV0               ; 19   write on cycle 18
        iny                     ; 21
        lda (ptr),y             ; 26
        sta AUDF0               ; 29   write on cycle 28
        iny                     ; 31
KS_A2:
        sta WSYNC
        FRAME                   ; 20
KS_B1:
        sta WSYNC
        lda (ptr),y             ;  5
        sta AUDC1               ;  8   write on cycle 7
        lsr                     ; 10
        lsr                     ; 12
        lsr                     ; 14
        lsr                     ; 16
        sta AUDV1               ; 19   write on cycle 18
        iny                     ; 21
        lda (ptr),y             ; 26
        sta AUDF1               ; 29   write on cycle 28
        iny                     ; 31   updates are 4 bytes, so a page changes only here
        bne :+                  ; 33 (34)
        NEXT_PAGE               ; 60
:       lda units1              ; 63
        sta wait                ; 66
        jmp KS_A                ; 69

; ----------------------------------
; KF: finer pitch (see "The synth player"). The A line writes channel 0's AUDF and services it, and counts
; the frame; the B line does the same for channel 1, then its step, through bstep: KF_Idle counts the pairs to
; the next update, whose steps take the B lines of 6 pairs (7 at a bank change):
;
;   S0  the count of updates, and the end     S3  AUDC1 (cycle 50), AUDV1 (61)
;   S1  AUDC0 (cycle 50), AUDV0 (61)          S4  channel 1's AUDF and fraction
;   S2  channel 0's AUDF and fraction         S5  the next page (S5b the next bank), and the wait
;
; The steps start on cycle 43 and must leave KF_A's sta WSYNC starting by 73. cnt counts the updates left:
; S0 ends the sample when it would go below 0.

; a channel's service: 32 cycles either way. It writes nothing: the next line of the channel writes kf_f.
.macro KF_SERVICE ch
        .local hold, done, next
        dec kf_cnt+ch           ;  5
        bpl hold                ;  7 (8)
next:   lda kf_acc+ch           ; 10   the hold is over: the next is N, or N + 1 on the fraction's carry
        clc                     ; 12
        adc kf_fr+ch            ; 15
        sta kf_acc+ch           ; 18
        lda kf_n+ch             ; 21
        adc #0                  ; 23
        sta kf_f+ch             ; 26
        sta kf_cnt+ch           ; 29   N + 1 services: 4 (N + 1) ticks, 4 periods
        jmp done                ; 32
hold:   jsr Wait12              ; 20
        jsr Wait12              ; 32
done:
        .assert >hold = >next, error, "KF_SERVICE's branch must not cross a page"
.endmacro

Wait12: rts
        .res 3, $EA             ; so that neither service's branch crosses a page, and the steps share one (the
                                ; asserts say when this needs changing)
KF_A:
        sta WSYNC
        lda kf_f                ;  3
        sta AUDF0               ;  6   write on cycle 5
        KF_SERVICE 0            ; 38
        FRAME                   ; 58 (51)
KF_B:
        sta WSYNC
        lda kf_f+1              ;  3
        sta AUDF1               ;  6   write on cycle 5
        KF_SERVICE 1            ; 38
        jmp (bstep)             ; 43

KF_Idle:                        ; 43
        dec wait                ; 48
        bne :+                  ; 50 (51)
        lda #<KF_S0             ; 52
        sta bstep               ; 55
:       jmp KF_A                ; 58 (54)

KF_S0:                          ; 43
        lda cnt_lo              ; 46
        bne :+                  ; 48 (49)
        dec cnt_hi              ; 53
        bmi KF_End1             ; 55 (56)
:       dec cnt_lo              ; 60 (54)
        lda #<KF_S1             ; 62
        sta bstep               ; 65
        jmp KF_A                ; 68
; the end, from S0's cycle 56: silence at once (the rest of the end is KF_End2-4, below)
KF_End1:                        ; 56
        lda #0                  ; 58
        sta AUDV0               ; 61   write on cycle 60
        sta AUDV1               ; 64   write on cycle 63
        lda #<KF_End2           ; 66
        sta bstep               ; 69
        jmp KF_A                ; 72

KF_S1:                          ; 43
        lda (ptr),y             ; 48
        sta AUDC0               ; 51   write on cycle 50
        lsr                     ; 53
        lsr                     ; 55
        lsr                     ; 57
        lsr                     ; 59
        sta AUDV0               ; 62   write on cycle 61
        iny                     ; 64
        lda #<KF_S2             ; 66
        sta bstep               ; 69
        jmp KF_A                ; 72

KF_S2:                          ; 43
        lda (ptr),y             ; 48
        tax                     ; 50
        and #$1F                ; 52
        sta kf_n                ; 55
        txa                     ; 57
        and #$E0                ; 59
        sta kf_fr               ; 62
        iny                     ; 64
        lda #<KF_S3             ; 66
        sta bstep               ; 69
        jmp KF_A                ; 72

KF_S3:                          ; 43
        lda (ptr),y             ; 48
        sta AUDC1               ; 51   write on cycle 50
        lsr                     ; 53
        lsr                     ; 55
        lsr                     ; 57
        lsr                     ; 59
        sta AUDV1               ; 62   write on cycle 61
        iny                     ; 64
        lda #<KF_S4             ; 66
        sta bstep               ; 69
        jmp KF_A                ; 72

KF_S4:                          ; 43
        lda (ptr),y             ; 48
        tax                     ; 50
        and #$1F                ; 52
        sta kf_n+1              ; 55
        txa                     ; 57
        and #$E0                ; 59
        sta kf_fr+1             ; 62
        iny                     ; 64   updates are 4 bytes, so a page changes only after this one
        lda #<KF_S5             ; 66
        sta bstep               ; 69
        jmp KF_A                ; 72

KF_S5:                          ; 43
        cpy #0                  ; 45
        bne KF_Wait             ; 47 (48)
        inc ptr+1               ; 52
        lda ptr+1               ; 55
        cmp #DATA_END_HI        ; 57
        beq :+                  ; 59 (60)
KF_Wait:                        ; 59 (48)
        lda units1              ; 62
        sta wait                ; 65
        lda #<KF_Idle           ; 67
        sta bstep               ; 70
        jmp KF_A                ; 73
:       lda #<KF_S5b            ; 62
        sta bstep               ; 65
        jmp KF_A                ; 68

KF_S5b:                         ; 43   Y = 0
        inc hot                 ; 48   the next bank's hotspot
        lda (hot),y             ; 53   the switch: the next instruction comes from the next bank
        lda #DATA_START_HI      ; 55
        sta ptr+1               ; 58
        lda units2              ; 61   this step took a pair more
        sta wait                ; 64
        lda #<KF_Idle           ; 66
        sta bstep               ; 69
        jmp KF_A                ; 72

; the rest of the end, over the B lines of 3 more pairs: KF's state back to 0 and the registers to 0, so the
; next start finds them as the first did
KF_End2:                        ; 43
        lda #0                  ; 45
        sta kf_n                ; 48
        sta kf_n+1              ; 51
        sta kf_fr               ; 54
        sta kf_fr+1             ; 57
        lda #<KF_End3           ; 59
        sta bstep               ; 62
        jmp KF_A                ; 65
KF_End3:                        ; 43   the next services hold 0: kf_f and kf_cnt become 0, kf_acc stays 0
        lda #0                  ; 45
        sta kf_cnt              ; 48
        sta kf_cnt+1            ; 51
        sta kf_acc              ; 54
        sta kf_acc+1            ; 57
        lda #<KF_End4           ; 59
        sta bstep               ; 62
        jmp KF_A                ; 65
KF_End4:                        ; 43   channel 0's service has run once more, and channel 1's on this line
        lda #0                  ; 45
        sta AUDC0               ; 48
        sta AUDC1               ; 51
        sta AUDF0               ; 54
        sta AUDF1               ; 57
        tax                     ; 59   the holds play X and v1: silence
        sta v1                  ; 62
        lda #<KF_Idle           ; 64
        sta bstep               ; 67
        jmp HoldA               ; 70   the hold PlayStart set, then AfterStart
KF_Last:

        .assert >KF_Idle = >KF_Last, error, "KF's steps must share a page (bstep's high byte is set once)"

.elseif .defined(MIX_PLAYER)

; ----------------------------------
; KM: channel 0 from an update every `units` pairs, channel 1 a value a pair (see "The mixed player"). Every line
; writes AUDV1 = v1 on cycle 5. The B line of each pair takes a step, through bstep, which reads the byte it needs
; and sets v1 for the next pair; X holds the sample's byte whose high nibble comes next. An update's u pairs:
;
;   pair 0      A: KM_AU writes channel 0 (c0, f0)      B: S0  v1 = X's high nibble; c0 = the next update's CV
;   pair 1      A: KM_ACount counts the updates          B: S1  a byte: X, v1 = its low nibble
;   pair 2                                               B: S2  v1 = X's high nibble; f0 = the next update's F
;   pairs 3, 4 .. u - 2                                  B: SP (a byte) and SH (the high nibble) in turn
;   pair u - 1                                           B: SL  a byte, the next update's first, then KM_AU or
;                                                               the end
;
; Every read may change the page or the bank (NEXT_PAGE); the slowest line is S2's, at 72.

; the steps, from cycle 11 of a B line; each must leave the next sta WSYNC starting by 73
KM_S0:
        txa                     ; 13
        lsr                     ; 15
        lsr                     ; 17
        lsr                     ; 19
        lsr                     ; 21
        sta v1                  ; 24
        lda (ptr),y             ; 29
        sta c0                  ; 32
        iny                     ; 34
        bne :+                  ; 36 (37)
        NEXT_PAGE               ; 63
:       lda #<KM_S1             ; 65
        sta bstep               ; 68
        jmp KM_ACount           ; 71

KM_S1:
        lda (ptr),y             ; 16
        tax                     ; 18
        and #$0F                ; 20
        sta v1                  ; 23
        iny                     ; 25
        bne :+                  ; 27 (28)
        NEXT_PAGE               ; 54
:       lda mleft               ; 57
        sta left                ; 60
        lda #<KM_S2             ; 62
        sta bstep               ; 65
        jmp KM_A                ; 68

KM_S2:
        txa                     ; 13
        lsr                     ; 15
        lsr                     ; 17
        lsr                     ; 19
        lsr                     ; 21
        sta v1                  ; 24
        lda (ptr),y             ; 29
        sta f0                  ; 32
        iny                     ; 34
        bne :+                  ; 36 (37)
        NEXT_PAGE               ; 63
:       lda s2next              ; 66
        sta bstep               ; 69
        jmp KM_A                ; 72

KM_SP:
        lda (ptr),y             ; 16
        tax                     ; 18
        and #$0F                ; 20
        sta v1                  ; 23
        iny                     ; 25
        bne :+                  ; 27 (28)
        NEXT_PAGE               ; 54
:       lda #<KM_SH             ; 56
        sta bstep               ; 59
        jmp KM_A                ; 62

KM_SH:
        txa                     ; 13
        lsr                     ; 15
        lsr                     ; 17
        lsr                     ; 19
        lsr                     ; 21
        sta v1                  ; 24
        dec left                ; 29
        bne :+                  ; 31 (32)
        lda #<KM_SL             ; 33
        sta bstep               ; 36
        jmp KM_A                ; 39
:       lda #<KM_SP             ; 34
        sta bstep               ; 37
        jmp KM_A                ; 40

KM_SL:
        lda (ptr),y             ; 16
        tax                     ; 18
        and #$0F                ; 20
        sta v1                  ; 23
        iny                     ; 25
        bne :+                  ; 27 (28)
        NEXT_PAGE               ; 54
:       lda #<KM_S0             ; 56
        sta bstep               ; 59
        lda more                ; 62
        beq :+                  ; 64 (65)
        jmp KM_AU               ; 67
:       jmp KM_End              ; 68
KM_Last:

; on PlayStart's B line, from cycle 58: the first update's CV
KM_Start:
        lda (ptr),y             ; 63   Y = 0
        sta c0                  ; 66
        iny                     ; 68
        jmp KM_Start2           ; 71
; an A line: its F and the sample's first byte, then a B line that writes nothing, and the first update
KM_Start2:
        sta WSYNC
        FRAME                   ; 20
        lda (ptr),y             ; 25
        sta f0                  ; 28
        iny                     ; 30
        lda (ptr),y             ; 35
        tax                     ; 37
        and #$0F                ; 39
        sta v1                  ; 42
        iny                     ; 44
        lda #<KM_S0             ; 46
        sta bstep               ; 49
        sta WSYNC
        jmp KM_AU               ;  3

; an update's first A line: channel 0's registers, in the same slots between ticks as KS's
KM_AU:
        sta WSYNC
        lda v1                  ;  3
        sta AUDV1               ;  6   write on cycle 5
        lda c0                  ;  9
        sta AUDC0               ; 12   write on cycle 11
        lsr                     ; 14
        lsr                     ; 16
        lsr                     ; 18
        lsr                     ; 20
        sta AUDV0               ; 23   write on cycle 22
        lda f0                  ; 26
        sta AUDF0               ; 29   write on cycle 28
        FRAME                   ; 49
        jmp KM_B                ; 52

; the second pair's A line: the updates left after this one, and whether this is the last
KM_ACount:
        sta WSYNC
        lda v1                  ;  3
        sta AUDV1               ;  6   write on cycle 5
        FRAME                   ; 26
        lda cnt_lo              ; 29
        bne :+                  ; 31 (32)
        dec cnt_hi              ; 36
:       dec cnt_lo              ; 41
        lda cnt_lo              ; 44
        ora cnt_hi              ; 47
        sta more                ; 50
        jmp KM_B                ; 53

KM_A:
        sta WSYNC
        lda v1                  ;  3
        sta AUDV1               ;  6   write on cycle 5
        FRAME                   ; 26
KM_B:
        sta WSYNC
        lda v1                  ;  3
        sta AUDV1               ;  6   write on cycle 5
        jmp (bstep)             ; 11

; the end, an A line: silence before the line's first sample, then the registers to 0 and the hold PlayStart set
KM_End:
        sta WSYNC
        lda #0                  ;  2
        sta AUDV1               ;  5   write on cycle 4
        sta AUDV0               ;  8   write on cycle 7
        sta AUDC0               ; 11   write on cycle 10
        sta AUDF0               ; 14   write on cycle 13
        tax                     ; 16   the holds play X and v1: silence
        sta v1                  ; 19
        FRAME                   ; 39
        jmp HoldB               ; 42

; set up at reset: mleft, s2next and bstep's high byte
KM_Init:
        lda HdrUnits
        lsr
        sec
        sbc #2
        sta mleft
        lda #<KM_SP
        ldy mleft
        bne :+
        lda #<KM_SL
:       sta s2next
        lda #>KM_S0
        sta bstep+1
        ldy #0
        rts

        .assert >KM_S0 = >KM_Last, error, "KM's steps must share a page (bstep's high byte is set once)"

.elseif .not .defined(CODEC_PLAYER)

; ----------------------------------
; K1B: a byte every line. Y is even on A lines and odd on B lines, so pages change on B lines; the
; data is an even number of bytes, so its end is found on an A line.

K1B_A:
        LINE                    ;  9
        FRAME                   ; 29
        CHECK_END EndOnA        ; 51 (53 + 8 = 61 at the end)
        READ_BYTE               ; 69
        iny                     ; 71
K1B_B:
        LINE                    ;  9
        READ_BYTE               ; 27
        iny                     ; 29
        bne :+                  ; 31 (32)
        NEXT_PAGE               ; 58
:       jmp K1B_A               ; 61

; ----------------------------------
; K1N: a byte every pair of lines, low nibble on B, high nibble on the next A

K1N_A:
        LINE                    ;  9
        FRAME                   ; 29
        CHECK_END EndOnA        ; 51 (61 at the end)
        lda (ptr),y             ; 56
        tax                     ; 58
K1N_B:
        LINE                    ;  9
        txa                     ; 11
        lsr                     ; 13
        lsr                     ; 15
        lsr                     ; 17
        lsr                     ; 19
        tax                     ; 21
        iny                     ; 23
        bne :+                  ; 25 (26)
        NEXT_PAGE               ; 52
:       jmp K1N_A               ; 55

; ----------------------------------
; KNB, KNN: a write every `units` pairs. The A line counts them; when it is time it goes to the B line
; that reads (fetch_vec), else to one that doesn't.

KN_A:
        LINE                    ;  9
        FRAME                   ; 29
        dec wait                ; 34
        bne KN_Hold             ; 36 (37)
        lda HdrUnits            ; 40
        sta wait                ; 43
        jmp (fetch_vec)         ; 48
KN_Hold:
        LINE                    ;  9
        jmp KN_A                ; 12

; KNB's reading line. The end is at an even Y and pages change after Y = 255, so not both at once.
KNB_B:
        LINE                    ;  9
        CHECK_END EndOnB        ; 14 (31; 33 to the end)
        READ_BYTE               ; 32 (44)
        iny                     ; 34 (46)
        bne :+                  ; 36 (49)
        NEXT_PAGE               ; 63
:       jmp KN_A                ; 66

; KNN's reading lines take turns: the low nibble with a new byte, then the high one
KNN_BLow:
        LINE                    ;  9
        CHECK_END EndOnB        ; 14 (31)
        lda (ptr),y             ; 36
        tax                     ; 33
        lda #<KNN_BHigh         ; 35
        sta fetch_vec           ; 38
        jmp KN_A                ; 41

KNN_BHigh:
        LINE                    ;  9
        txa                     ; 11
        lsr                     ; 13
        lsr                     ; 15
        lsr                     ; 17
        lsr                     ; 19
        tax                     ; 21
        lda #<KNN_BLow          ; 23
        sta fetch_vec           ; 26
        iny                     ; 28
        bne :+                  ; 30 (31)
        NEXT_PAGE               ; 57
:       jmp KN_A                ; 60

        .assert >KNN_BLow = >KNN_BHigh, error, "KNN's two B lines must share a page (fetch_vec's high byte is set once)"

; ----------------------------------
; K2N: two writes a line. Each line writes the byte read on the line before (its low nibble, then its
; high one) and reads the next. The data is an even number of bytes, so the end is found on an A line
; and pages change on B lines. Reading the byte past the end is harmless: on the end, the line's two
; writes are done and the next line is silent.

K2N_A:
        sta WSYNC
        stx AUDV0               ;  3   write on cycle 2
        lda (ptr),y             ;  8
        tax                     ; 10
        lda hi                  ; 13
        sta AUDV0               ; 16   write on cycle 15
        txa                     ; 18
        lsr                     ; 20
        lsr                     ; 22
        lsr                     ; 24
        lsr                     ; 26
        sta hi                  ; 29
        CHECK_END EndOnA        ; 34 (51; 53 + 11 = 64 at the end)
        iny                     ; 36 (53)
        FRAME                   ; 49 (73)
K2N_B:
        sta WSYNC
        stx AUDV0               ;  3   write on cycle 2
        lda (ptr),y             ;  8
        tax                     ; 10
        lda hi                  ; 13
        sta AUDV0               ; 16   write on cycle 15
        txa                     ; 18
        lsr                     ; 20
        lsr                     ; 22
        lsr                     ; 24
        lsr                     ; 26
        sta hi                  ; 29
        iny                     ; 31
        bne :+                  ; 33 (34)
        NEXT_PAGE               ; 60
:       jmp K2N_A               ; 63

.else

; ----------------------------------
; The codec kernels, KC2 and KC1: 2-bit or 1-bit codes, a write every `units` pairs of lines. The A line
; that decodes falls into the B line, which every fourth (KC2) or eighth (KC1) time reads the next byte. The
; data is an even number of bytes, so the end (at an even Y) and a page change (after Y = 255) are never on
; one line. Cycles are KC2's; KC1 has one `asl bits` less, so its A line ends at 66.

.macro CODEC_KERNEL name, mask, per_byte
        .local A_line, B_line, next, hold
; on PlayStart's B line, from cycle 58: the first byte (GapStart set left)
.ident(.concat(name, "_Start")):
        lda (ptr),y             ; 63   Y = 0
        sta bits                ; 66
        iny                     ; 68
A_line:
        LINE                    ;  9
        FRAME                   ; 29
        dec wait                ; 34
        bne hold                ; 36 (37)
        lda HdrUnits            ; 40
        sta wait                ; 43
        txa                     ; 45   A = the code in the top bits, the state below them
        eor bits                ; 48
        and #mask               ; 50
        eor bits                ; 53
        tax                     ; 55
        lda CodecTable,x        ; 59   the table is page aligned: no page crossing
        tax                     ; 61
        .repeat 8 / per_byte
        asl bits                ; 66, 71
        .endrepeat
B_line:
        LINE                    ;  9
        dec left                ; 14
        bne next                ; 16 (17)
        lda #per_byte           ; 18
        sta left                ; 21
        CHECK_END KC_End        ; 27 (43; 45 to the end)
        lda (ptr),y             ; 32 (48)
        sta bits                ; 35 (51)
        iny                     ; 37 (53)
        bne A_line              ; 39 (40, or 56)
        NEXT_PAGE               ; 66
next:
        jmp A_line              ; 69 (20)
hold:
        LINE                    ;  9
        jmp A_line              ; 12
.endmacro

        CODEC_KERNEL "KC2", $3F, 4
        CODEC_KERNEL "KC1", $7F, 8

; the end, found on a B line: the value written at its start (the last) plays `units` pairs of lines in all,
; to the next A line that would decode, as the others do; then silence, and AfterStart
KC_End:
        lda HdrUnits            ; 49
        sta hold_left           ; 52
        jmp KC_EndA             ; 55
KC_EndA:
        LINE                    ;  9
        FRAME                   ; 29
        dec hold_left           ; 34
        bne KC_EndB             ; 36 (37)
        ldx #0                  ; 38
        stx v1                  ; 41
        lda #1                  ; 43
        sta hold_left           ; 46   then HoldB's one B line, and AfterStart
        jmp HoldB               ; 49
KC_EndB:
        LINE                    ;  9
        jmp KC_EndA             ; 12

        .segment "TABLE"
CodecTable:     .res 256        ; [page] the codec's table, in every bank

.endif

; ----------------------------------
; vectors

        .segment "VECTORS"
        .word Reset             ; NMI
        .word Reset             ; RESET
        .word Reset             ; IRQ
