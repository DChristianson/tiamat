; Enkidu hardware registers and screen layout, shared by the assembly files.
; The screen layout must match screen.h.

PPUCTRL         = $2000
PPUMASK         = $2001
PPUSTATUS       = $2002
OAMADDR         = $2003
PPUSCROLL       = $2005
PPUADDR         = $2006
PPUDATA         = $2007
DMC_FREQ        = $4010
OAMDMA          = $4014
APU_STATUS      = $4015
JOY1            = $4016     ; write: strobe (bit 0), keyboard column (bit 1), enable (bit 2)
JOY2            = $4017     ; read: port 2 and expansion; write: APU frame counter

MMC3_BANK_SELECT = $8000
MMC3_BANK_DATA   = $8001
MMC3_MIRRORING   = $A000
MMC3_PRG_RAM     = $A001
MMC3_IRQ_DISABLE = $E000

; PRG banks (8 KB): see mmc3.cfg
PRG_BANK_8000   = 12        ; the C code's banks at $8000 and $A000 (14 and 15 are fixed)
PRG_BANK_A000   = 13
EXAMPLES_BANK   = 0         ; the example library, mapped at $8000 by bank_peek

PPUCTRL_NMI     = $80       ; NMI on, nametable 0, +1 increment, both pattern tables 0
PPUMASK_SHOW    = $1E       ; background and sprites, including the left 8 pixels

NT0             = $2000

; the status bar is screen rows 26 and 27: the bottom half of attribute row 6,
; set to background palette 1
STATUS_ATTR_ROW = 6
STATUS_ATTR     = $50

; rows the NMI copies each frame (see screen.h)
VRAM_SLOTS      = 4
VRAM_SLOT_COLS  = 32
