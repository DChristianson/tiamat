
DEFAULT_TARGET: all

ROMDIR = roms
INCS = $(wildcard _*.asm) $(wildcard include/*.h)
ASMS = ttbbdd.asm tiamat.asm keytest.asm
SYSTEMS = NTSC PAL60
ROMS = $(foreach ASM, $(ASMS), $(foreach SYSTEM,$(SYSTEMS),$(ROMDIR)/$(ASM:.asm=)_$(SYSTEM).a26))
TIMESTAMP = `date +"%Y%m%d"`
PUBLISHDIR = publish

all: $(PUBLISHDIR) $(ROMDIR) $(ROMS) 

$(PUBLISHDIR):
	mkdir -p $@
	touch $@

$(ROMDIR):
	mkdir -p $@
	touch $@

$(ROMS): $(ASMS) $(INCS)
	$(eval ASM := $(word 2,$(subst _, ,$(subst /, ,$@))))
	$(eval SYSTEM := $(word 2,$(subst ., ,$(subst _, ,$@))))
	dasm $(ASM).asm -Iinclude -p10 -f3 -v4 -o$@ -s$(@:.a26=.sym) -l$(@:.a26=.lst) -MSYSTEM=$(SYSTEM) > $(@:.a26=.log)
	cat $(SYSTEM).script > $(@:.a26=.script)
	cp $@ $(PUBLISHDIR)/$(ASM)_$(SYSTEM)_$(TIMESTAMP).a26

.PHONY: clean
clean:
	rm $(ROMDIR)/*
