
TARGET ?= a78_6502

BUILD_DIR ?= ../../build
OUTDIR := $(BUILD_DIR)/$(TARGET)


CC := ../../../cc65/bin/cl65
CFLAGS := -O -t atari7800 -I . -I ../c
BIN := $(OUTDIR)/tiamat.a78
OUTPUTS := build
DEPS := -L$(OUTDIR) -ltiamat
# arm-none-eabi-gcc -r -mlong-calls -fno-exceptions -march=armv6-m main.c ../c/tiamat.c audio_driver.c ../c/repl.c -I ../c -o main.bin -O1 -Wall -lgcc                  


SRCS := $(wildcard *.c) 
OBJS := $(patsubst %.c,$(OUTDIR)/%.o,$(SRCS))

.PHONY: all build clean
all: build

$(OUTDIR)/%.o: %.c
	@mkdir -p $(dir $@)
	$(CC) -c $(CFLAGS)  -o $@ $<

$(BIN): $(OBJS) 
	@mkdir -p $(dir $(BIN))
	$(CC) $(CFLAGS) $(DEPS) $^ -o $(BIN)

build: $(BIN)

clean:
	rm -rf $(OUTDIR)
