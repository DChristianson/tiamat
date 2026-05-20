
TARGET ?= a26_elf

BUILD_DIR ?= ../../build
OUTDIR := $(BUILD_DIR)/$(TARGET)

CC := arm-none-eabi-gcc
CFLAGS := -r -mlong-calls -fno-exceptions -march=armv6-m -I. -I../c -O1 -Wall -lgcc
BIN := $(OUTDIR)/tiamat.a26
OUTPUTS := build
DEPS := -L$(OUTDIR) -ltiamat -lgcc
# arm-none-eabi-gcc -r -mlong-calls -fno-exceptions -march=armv6-m main.c ../c/tiamat.c audio_driver.c ../c/repl.c -I ../c -o main.bin -O1 -Wall -lgcc                  
# arm-none-eabi-gcc -r -mlong-calls -fno-exceptions -march=armv6-m main.c ../c/tiamat.c audio_driver.c ./example_library.c ../c/repl.c -I ../c -o main.bin -O1 -Wall -lgcc

SRCS := $(wildcard *.c) 
OBJS := $(patsubst %.c,$(OUTDIR)/%.o,$(SRCS))

.PHONY: all build clean
all: build

$(OUTDIR)/%.o: %.c
	@mkdir -p $(dir $@)
	$(CC) -c $(CFLAGS) $< -o $@

$(BIN): $(OBJS) 
	@mkdir -p $(dir $(BIN))
	$(CC) $(CFLAGS) -Wl,--whole-archive $(DEPS) $^ -o $(BIN)

build: $(BIN)

clean:
	rm -rf $(OUTDIR)
