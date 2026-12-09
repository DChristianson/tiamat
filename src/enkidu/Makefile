# Enkidu (NES/Famicom) ROMs. For now only the input test, which the web page boots.
#   inputtest.nes  NROM; shows the two NES-port Vaus values and the Family BASIC keyboard matrix

OUTDIR = ../../build/enkidu

# CA65 and LD65 come from the shared toolchain config
include ../../tools.mk

all: $(OUTDIR)/inputtest.nes

# the 7800 editor font, as an NES pattern table
$(OUTDIR)/font.chr: ../a78/repl_font.s ../../scripts/a78_font_to_chr.py
	@mkdir -p $(OUTDIR)
	python3 ../../scripts/a78_font_to_chr.py $< $@

$(OUTDIR)/%.nes: %.s nrom.cfg $(OUTDIR)/font.chr
	$(call require_tool,$(CA65))
	$(call require_tool,$(LD65))
	$(CA65) -t nes --bin-include-dir $(OUTDIR) -l $(OUTDIR)/$*.lst -o $(OUTDIR)/$*.o $<
	$(LD65) -C nrom.cfg -m $(OUTDIR)/$*.map -Ln $(OUTDIR)/$*.sym -o $@ $(OUTDIR)/$*.o

.PHONY: all clean
clean:
	rm -rf $(OUTDIR)
