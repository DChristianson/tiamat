; envelope_note, envelope_rest and envelope_cut (src/c/envelope.h) in 6502 for the
; 7800: the C entry points for envelope_event.inc. envelope.c leaves out its C
; copies when ENVELOPE_EVENTS_ASM is 1 (config.mk).

        .include        "zeropage.inc"
        .import         popa
        .import         _envelopes
        .import         _env_dur
        .import         _env_row
        .import         _env_pos
        .import         _env_left
        .import         _env_hold
        .import         _env_rel
        .import         _env_stretch
        .import         _env_note
        .import         _env_gate
        .import         _channel_env
        .import         _channel_decay_shift
        .export         _envelope_note
        .export         _envelope_rest
        .export         _envelope_cut

ENV_TMP = tmp1

        .code

; void envelope_note(uint8_t channel, uint8_t note): note in A, channel on the C stack
_envelope_note:
        pha
        jsr popa
        tax
        pla
        jmp _tm_env_note

; void envelope_rest(uint8_t channel)
_envelope_rest:
        tax
        jmp _tm_env_rest

; void envelope_cut(uint8_t channel)
_envelope_cut:
        tax
        jmp _tm_env_cut

        .include        "envelope_event.inc"
