
DEFAULT_TARGET: all

ROMDIR = ../../build/a26_demos
INCS = $(wildcard _*.asm) $(wildcard include/*.h)
ASMS = tiamat.asm keytest.asm
SYSTEMS = NTSC PAL60
ROMS = $(foreach ASM, $(ASMS), $(foreach SYSTEM,$(SYSTEMS),$(ASM:.asm=)_$(SYSTEM).a26))

# DASM, CA65 and LD65 come from the shared toolchain config
include ../../tools.mk

# ca65 ROMs, linked with the 2600 copies of the a78 audio driver and interrupt handler.
# These copies diverge from src/a78 on purpose (demo/test variants); don't sync them.
OBJDIR = $(ROMDIR)/obj
CA65_ASMS = notetest portamento freqsync calibrate samplay samcodec samsynth sammix
CA65_ROMS = $(foreach ASM,$(CA65_ASMS),$(foreach SYSTEM,$(SYSTEMS),$(ASM)_$(SYSTEM).a26))
notetest_OBJS = $(OBJDIR)/audio_driver.o $(OBJDIR)/audio_interrupt.o
portamento_OBJS = $(OBJDIR)/audio_interrupt.o
# a ROM can set <name>_SRC to build from another ROM's source and <name>_DEFINES for
# extra ca65 defines; the default source is <name>.s. <name>_CFG picks another linker config.
samplay_CFG = a26_samplay.cfg
# samcodec: the sample player for the compressed codecs, from samplay.s
samcodec_SRC = samplay.s
samcodec_DEFINES = -D CODEC_PLAYER
samcodec_CFG = a26_samcodec.cfg
# samsynth: the player for resynthesis, from samplay.s
samsynth_SRC = samplay.s
samsynth_DEFINES = -D SYNTH_PLAYER
samsynth_CFG = a26_samsynth.cfg
# sammix: the mixed player (one channel resynthesized, the other a sample), from samplay.s
sammix_SRC = samplay.s
sammix_DEFINES = -D MIX_PLAYER
sammix_CFG = a26_samplay.cfg
CA65_SRCS = $(sort $(foreach ASM,$(CA65_ASMS),$(or $($(ASM)_SRC),$(ASM).s)))
AUDIO_OBJS = $(sort $(foreach ASM,$(CA65_ASMS),$($(ASM)_OBJS)))

all: $(ROMDIR) $(ROMS) $(CA65_ROMS)

$(ROMDIR):
	mkdir -p $@
	touch $@

$(ROMS): $(ASMS) $(INCS)
	$(eval ASM := $(word 1,$(subst _, ,$(subst /, ,$@))))
	$(eval SYSTEM := $(word 2,$(subst ., ,$(subst _, ,$@))))
	$(call require_tool,$(DASM))
	$(DASM) $(ASM).asm -Iinclude -p10 -f3 -v4 -o$(ROMDIR)/$@ -s$(ROMDIR)/$(@:.a26=.sym) -l$(ROMDIR)/$(@:.a26=.lst) -MSYSTEM=$(SYSTEM) > $(ROMDIR)/$(@:.a26=.log)
	cat $(SYSTEM).script > $(ROMDIR)/$(@:.a26=.script)

$(OBJDIR)/%.o: %.s
	$(call require_tool,$(CA65))
	@mkdir -p $(dir $@)
	$(CA65) -t atari2600 -o $@ $<

$(CA65_ROMS): $(CA65_SRCS) a26_ca65.cfg a26_samplay.cfg a26_samcodec.cfg a26_samsynth.cfg $(AUDIO_OBJS)
	$(eval ASM := $(word 1,$(subst _, ,$(@:.a26=))))
	$(eval SYSTEM := $(word 2,$(subst _, ,$(@:.a26=))))
	$(call require_tool,$(CA65))
	$(call require_tool,$(LD65))
	@mkdir -p $(OBJDIR) $(ROMDIR)
	$(CA65) -t atari2600 -D SYSTEM_$(SYSTEM) -l $(ROMDIR)/$(@:.a26=.lst) $($(ASM)_DEFINES) -o $(OBJDIR)/$(@:.a26=.o) $(or $($(ASM)_SRC),$(ASM).s)
	$(LD65) -C $(or $($(ASM)_CFG),a26_ca65.cfg) -m $(ROMDIR)/$(@:.a26=.map) -Ln $(ROMDIR)/$(@:.a26=.sym) -o $(ROMDIR)/$@ $(OBJDIR)/$(@:.a26=.o) $($(ASM)_OBJS)
	cat $(SYSTEM).script > $(ROMDIR)/$(@:.a26=.script)

.PHONY: clean
clean:
	rm -rf ../../build/a26_demos
