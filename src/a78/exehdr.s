;
; A78 cartridge header for emulators (128 bytes, placed in the EXEHDR segment at
; the start of the .a78 file by tiamat.cfg).
;
; Replaces cc65's libsrc/atari7800/exehdr.s: defining __EXEHDR__ here keeps the
; library version from being linked. cc65's copy hardcodes a joystick and skips
; bytes 59-62, which shifts every later field by 4.
;
; KeyPortari is not declared here; emulators should detect it by the "KEYPORTARI"
; signature in ROM (see keyportari.s), the same way as the 2600 build.
;
        .export         __EXEHDR__: absolute = 1
        .import         __CARTSIZE__

        .segment "EXEHDR"
                                                ; offset
        .byte   3                               ; 0      header version
        .byte   "ATARI7800"                     ; 1-16   magic, space padded
        .res    16 - 9, ' '
        .byte   "Tiamat"                        ; 17-48  title, null padded
        .res    32 - 6, 0
        .byte   0, 0, >__CARTSIZE__, 0          ; 49-52  ROM size, big endian
        .byte   0, 0                            ; 53-54  cart type: normal
        .byte   3                               ; 55     controller 1: paddles
        .byte   0                               ; 56     controller 2: none
        .byte   0                               ; 57     NTSC, component
        .byte   0                               ; 58     save device: none
        .res    4, 0                            ; 59-62  reserved
        .byte   0                               ; 63     no expansion module
        .res    100 - 64, 0                     ; 64-99  unused
        .byte   "ACTUAL CART DATA STARTS HERE"  ; 100-127
        .assert * = 128, error, "A78 header must be 128 bytes"
