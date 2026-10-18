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
  CC := ../../../cc65/bin/cl65
  LINK := ../../../cc65/bin/ar65
  CFLAGS := -c -O -t atari7800 -I .
  CONFIG_MK := ../a78/config.mk
  include $(CONFIG_MK)
  DFLAGS := $(A78_DFLAGS)
  LFLAGS := r
  LIB := $(OUTDIR)/libtiamat.a
  OUTPUTS := build

else ifeq ($(TARGET),a26_elf)
  CC := arm-none-eabi-gcc
  LINK := arm-none-eabi-ar
  CFLAGS := -c -r -mlong-calls -fno-exceptions -march=armv6-m -I. -Wextra -O1 -Wall 
  # the ELF loader has no __assert_func, so compile asserts out
  DFLAGS := -D NDEBUG
  LFLAGS := rc
  LIB := $(OUTDIR)/libtiamat.a
  OUTPUTS := build
  
else
  CC := gcc
  LINK := ar
  CFLAGS := -c -I. -Wall -Wextra -O2
  LFLAGS := rcs
  TFLAGS := -I. -Wall -Wextra -O2
  LIB := $(OUTDIR)/libtiamat.a
  OUTPUTS := build test

endif

TEST_SRCS := $(wildcard *.test.c)
SRCS := $(filter-out $(TEST_SRCS), $(wildcard *.c))
OBJS := $(patsubst %.c,$(OUTDIR)/%.o,$(SRCS))
TEST_OBJS := $(patsubst %.c,$(OUTDIR)/%.o,$(TEST_SRCS))
TESTS := $(patsubst %.test.c,$(OUTDIR)/%_test,$(TEST_SRCS))
# rebuild objects when the platform size configuration changes
$(OBJS): $(CONFIG_MK)
TOKEN_PARSE_NOTES_TEST := $(OUTDIR)/token_parse_notes_test
SCALES_TEST := $(OUTDIR)/scales_test

.PHONY: all build clean test
all: $(OUTPUTS)

$(OUTDIR)/%.o: %.c
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) $(DFLAGS) -o $@ $< 

$(LIB): $(OBJS) 
	@mkdir -p $(dir $(LIB))
	$(LINK) $(LFLAGS) $(LIB) $^

$(OUTDIR)/%_test: %.test.o $(LIB)
	$(CC) $(TFLAGS) -L$(OUTDIR) -ltiamat $< -o $@

test: $(TESTS)
	$(TOKEN_PARSE_NOTES_TEST)
	$(SCALES_TEST)

build: $(LIB)

clean:
	rm -rf $(OUTDIR)
