
TARGET ?= a78_6502

BUILD_DIR ?= ../../build
OUTDIR := $(BUILD_DIR)/$(TARGET)

include ../../tools.mk
CC := $(CL65)
AS := $(CA65)
include config.mk

CFLAGS := -O -t atari7800 -I . -I ../c $(A78_DFLAGS)
ASFLAGS := -t atari7800 -I . -I ../c $(A78_DFLAGS)
LDFLAGS := -t atari7800
BIN := $(OUTDIR)/tiamat.a78
MAP := $(OUTDIR)/tiamat.map
CFG := tiamat.cfg
OUTPUTS := build
LIB := $(OUTDIR)/libtiamat.a

C_SRCS := $(wildcard *.c)
ASM_SRCS := $(wildcard *.s)
C_OBJS := $(patsubst %.c,$(OUTDIR)/%.o,$(C_SRCS))
ASM_OBJS := $(patsubst %.s,$(OUTDIR)/%.o,$(ASM_SRCS))

.PHONY: all build clean
all: build

$(OUTDIR)/%.o: %.c config.mk
	$(call require_tool,$(CC))
	@mkdir -p $(dir $@)
	$(CC) -c $(CFLAGS) -l $(OUTDIR)/$*.l -o $@ $<

$(OUTDIR)/%.o: %.s config.mk
	$(call require_tool,$(AS))
	@mkdir -p $(dir $@)
	$(AS) $(ASFLAGS) -o $@ $<

# the 6502 the driver and the envelope events include
$(OUTDIR)/audio_driver.o: envelope_step.inc
$(OUTDIR)/envelope_event.o: envelope_event.inc

$(BIN): $(C_OBJS) $(ASM_OBJS) $(LIB) $(CFG)
	@mkdir -p $(dir $(BIN))
	$(CC) $(LDFLAGS) -C $(CFG) -m $(MAP) -o $(BIN) $(C_OBJS) $(ASM_OBJS) $(LIB)

build: $(BIN)

clean:
	rm -rf $(OUTDIR)
