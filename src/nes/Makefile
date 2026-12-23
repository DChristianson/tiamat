# Enkidu (NES/Famicom) ROMs:
#   enkidu.nes     the TIAMAT editor; MMC3, links libtiamat.a from src/c (TARGET=nes_6502,
#                  built first by the top-level build-nes-lib)
#   inputtest.nes  NROM; shows the two NES-port Vaus values and the Family BASIC keyboard matrix

OUTDIR = ../../build/nes
LIBDIR = ../../build/nes_6502

# CL65, CA65 and LD65 come from the shared toolchain config
include ../../tools.mk
include config.mk

CFLAGS  := -O -t nes -I . -I ../c $(NES_DFLAGS)
ASFLAGS := -t nes -I . -I ../c -I $(OUTDIR) --bin-include-dir $(OUTDIR) $(NES_DFLAGS)

TIAMAT_C := main.c example_library.c keyboard.c
TIAMAT_S := crt0.s nmi.s audio_driver.s envelope.s kbd_scan.s
TIAMAT_OBJS := $(patsubst %.c,$(OUTDIR)/obj/%.o,$(TIAMAT_C)) $(patsubst %.s,$(OUTDIR)/obj/%.o,$(TIAMAT_S))
LIB := $(LIBDIR)/libtiamat.a

all: $(OUTDIR)/enkidu.nes $(OUTDIR)/inputtest.nes

# the 7800 editor font, as an NES pattern table
$(OUTDIR)/font.chr: ../a78/repl_font.s ../../scripts/a78_font_to_chr.py
	@mkdir -p $(OUTDIR)
	python3 ../../scripts/a78_font_to_chr.py $< $@

# period table and DMC drum samples for the audio driver
$(OUTDIR)/audio_tables.inc: ../../scripts/nes_audio_tables.py
	@mkdir -p $(OUTDIR)
	python3 $< $@

$(OUTDIR)/obj/audio_driver.o: $(OUTDIR)/audio_tables.inc ../a78/envelope_step.inc

# the envelope events are the 7800's 6502
$(OUTDIR)/obj/envelope.o: ../a78/envelope_event.inc

# the example library goes in PRG bank 0 (mmc3.cfg)
$(OUTDIR)/obj/example_library.o: CFLAGS += --rodata-name EXAMPLES

$(OUTDIR)/inputtest.nes: inputtest.s nrom.cfg $(OUTDIR)/font.chr
	$(call require_tool,$(CA65))
	$(call require_tool,$(LD65))
	$(CA65) -t nes --bin-include-dir $(OUTDIR) -l $(OUTDIR)/inputtest.lst -o $(OUTDIR)/inputtest.o $<
	$(LD65) -C nrom.cfg -m $(OUTDIR)/inputtest.map -Ln $(OUTDIR)/inputtest.sym -o $@ $(OUTDIR)/inputtest.o

$(OUTDIR)/obj/%.o: %.c config.mk screen.h audio_driver.h input.h
	$(call require_tool,$(CL65))
	@mkdir -p $(dir $@)
	$(CL65) -c $(CFLAGS) -l $(OUTDIR)/obj/$*.lst -o $@ $<

$(OUTDIR)/obj/%.o: %.s config.mk nes.inc $(OUTDIR)/font.chr
	$(call require_tool,$(CA65))
	@mkdir -p $(dir $@)
	$(CA65) $(ASFLAGS) -l $(OUTDIR)/obj/$*.lst -o $@ $<

$(OUTDIR)/enkidu.nes: $(TIAMAT_OBJS) $(LIB) mmc3.cfg
	$(CL65) -t nes -C mmc3.cfg -m $(OUTDIR)/enkidu.map -Ln $(OUTDIR)/enkidu.sym \
		-o $@ $(TIAMAT_OBJS) $(LIB)

.PHONY: all clean
clean:
	rm -rf $(OUTDIR)
