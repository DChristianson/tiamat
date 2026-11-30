
TARGET ?= a26_elf

BUILD_DIR ?= ../../build
OUTDIR := $(BUILD_DIR)/$(TARGET)

include ../../tools.mk
CC := $(ARM_CC)
CFLAGS := -r -mlong-calls -fno-exceptions -march=armv6-m -I. -I../c -O1 -Wall -lgcc
BIN := $(OUTDIR)/tiamat_elf.a26
OUTPUTS := build
LIB := $(OUTDIR)/libtiamat.a
# objects first so the archives are searched for only what the objects reference;
# the ELF loader resolves vcsLib functions, memset and memcpy, anything else left undefined faults when called
DEPS := -L$(OUTDIR) -ltiamat -lgcc

SRCS := $(wildcard *.c) 
OBJS := $(patsubst %.c,$(OUTDIR)/%.o,$(SRCS))

.PHONY: all build clean
all: build

$(OUTDIR)/%.o: %.c
	$(call require_tool,$(CC))
	@mkdir -p $(dir $@)
	$(CC) -c $(CFLAGS) $< -o $@

$(BIN): $(OBJS) $(LIB)
	@mkdir -p $(dir $(BIN))
	$(CC) $(CFLAGS) $(OBJS) $(DEPS) -o $(BIN)

build: $(BIN)

clean:
	rm -rf $(OUTDIR)
