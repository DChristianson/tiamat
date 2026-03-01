# Parametric Makefile: build with TARGET=gcc (host) or TARGET=cc65 (cc65 toolchain)
# Usage:
#  make -C src/c build          -> builds with default TARGET (gcc)
#  make -C src/c build TARGET=cc65
#  make -C src/c clean
#  make -C src/c build TARGET=arm

# platform/arch detection
PLATFORM ?= $(shell uname -s | tr 'A-Z' 'a-z')
ARCH ?= $(shell uname -m)
TARGET ?= ${PLATFORM}_${ARCH}

BUILD_DIR ?= ../../build
OUTDIR := $(BUILD_DIR)/$(TARGET)


ifeq ($(TARGET),a78_6502)
  CC := cc65
  LINK := cl65
  CFLAGS := -O -t atari -I.
  LFLAGS := -O -t atari -I.
  LIB := $(OUTDIR)/libtiamat.a
  OUTPUTS := build

else ifeq ($(TARGET),a26_elf)
  CC := arm-none-eabi-gcc
  LINK := arm-none-eabi-ar
  CFLAGS := -r -mlong-calls -fno-exceptions -march=armv6-m -I. -Wextra -O1 -Wall 
  LFLAGS := rc
  LIB := $(OUTDIR)/libtiamat.a
  OUTPUTS := build
  
else
  CC := gcc
  LINK := ar
  CFLAGS := -I. -Wall -Wextra -O2
  LFLAGS := rcs
  LIB := $(OUTDIR)/libtiamat.a
  OUTPUTS := build test

endif

TEST_SRCS := $(wildcard *.test.c)
SRCS := $(filter-out $(TEST_SRCS), $(wildcard *.c))
OBJS := $(patsubst %.c,$(OUTDIR)/%.o,$(SRCS))
TEST_OBJS := $(patsubst %.c,$(OUTDIR)/%.o,$(TEST_SRCS))
TESTS := $(patsubst %.test.c,$(OUTDIR)/%_test,$(TEST_SRCS))

.PHONY: all build clean test
all: $(OUTPUTS)

$(OUTDIR)/%.o: %.c
	@mkdir -p $(dir $@)
	$(CC) -c $(CFLAGS) $< -o $@

$(LIB): $(OBJS) 
	@mkdir -p $(dir $(LIB))
	$(LINK) $(LFLAGS) $(LIB) $^

$(OUTDIR)/%_test: %.test.o $(LIB)
	$(CC) $(CFLAGS) -L$(OUTDIR) -ltiamat $< -o $@

test: $(TESTS)

build: $(LIB)

clean:
	rm -rf $(OUTDIR)
