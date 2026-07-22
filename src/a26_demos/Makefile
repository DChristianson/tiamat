
DEFAULT_TARGET: all

ROMDIR = ../../build/roms
INCS = $(wildcard _*.asm) $(wildcard include/*.h)
ASMS = ttbbdd.asm tiamat.asm keytest.asm
SYSTEMS = NTSC PAL60
ROMS = $(foreach ASM, $(ASMS), $(foreach SYSTEM,$(SYSTEMS),$(ASM:.asm=)_$(SYSTEM).a26))
TIMESTAMP = `date +"%Y%m%d"`
PUBLISHDIR = ../../publish

all: $(PUBLISHDIR) $(ROMDIR) $(ROMS) 

$(PUBLISHDIR):
	mkdir -p $@
	touch $@

$(ROMDIR):
	mkdir -p $@
	touch $@

$(ROMS): $(ASMS) $(INCS)
	$(eval ASM := $(word 1,$(subst _, ,$(subst /, ,$@))))
	$(eval SYSTEM := $(word 2,$(subst ., ,$(subst _, ,$@))))
	dasm $(ASM).asm -Iinclude -p10 -f3 -v4 -o$(ROMDIR)/$@ -s$(ROMDIR)/$(@:.a26=.sym) -l$(ROMDIR)/$(@:.a26=.lst) -MSYSTEM=$(SYSTEM) > $(ROMDIR)/$(@:.a26=.log)
	cat $(SYSTEM).script > $(ROMDIR)/$(@:.a26=.script)
	cp $(ROMDIR)/$@ $(PUBLISHDIR)/$(ASM)_$(SYSTEM)_$(TIMESTAMP).a26

.PHONY: clean
clean:
	rm $(ROMDIR)/*
