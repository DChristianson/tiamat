
TARGET ?= a78_6502

BUILD_DIR ?= ../../build
OUTDIR := $(BUILD_DIR)/$(TARGET)

CC := ../../../cc65/bin/cl65
AS := ../../../cc65/bin/ca65
CFLAGS := -O -t atari7800 -I . -I ../c
ASFLAGS := -t atari7800 -I . -I ../c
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

$(OUTDIR)/%.o: %.c
	@mkdir -p $(dir $@)
	$(CC) -c $(CFLAGS) -l $(OUTDIR)/$*.l -o $@ $<

$(OUTDIR)/%.o: %.s
	@mkdir -p $(dir $@)
	$(AS) $(ASFLAGS) -o $@ $<

$(BIN): $(C_OBJS) $(ASM_OBJS) $(LIB)
	@mkdir -p $(dir $(BIN))
	$(CC) $(LDFLAGS) -C $(CFG) -m $(MAP) -o $(BIN) $(C_OBJS) $(ASM_OBJS) $(LIB)

build: $(BIN)

clean:
	rm -rf $(OUTDIR)
