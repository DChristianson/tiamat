# Parametric Makefile: build with TARGET=gcc (host) or TARGET=cc65 (cc65 toolchain)
# Usage:
#  make -C src/c build          -> builds with default TARGET (gcc)
#  make -C src/c build TARGET=cc65
#  make -C src/c clean
#  make -C src/c build TARGET=arm
#  make -C src/c tiamat_test CHANNELS=5   -> host tiamat_test with MAX_CHANNELS=5, in build/<host>_5ch

# platform/arch detection
PLATFORM ?= $(shell uname -s | tr 'A-Z' 'a-z')
ARCH ?= $(shell uname -m)
TARGET ?= ${PLATFORM}_${ARCH}

BUILD_DIR ?= ../../build
include ../../tools.mk
OUTDIR := $(BUILD_DIR)/$(TARGET)
# CHANNELS=n: a host build with MAX_CHANNELS=n (default 2, see platform.h), kept in its own directory
ifdef CHANNELS
  OUTDIR := $(OUTDIR)_$(CHANNELS)ch
endif


ifeq ($(TARGET),a78_6502)
  CC := $(CL65)
  LINK := $(AR65)
  CFLAGS := -c -Oirs -t atari7800 -I .
  CONFIG_MK := ../a78/config.mk
  include $(CONFIG_MK)
  DFLAGS := $(A78_DFLAGS)
  LFLAGS := r
  LIB := $(OUTDIR)/libtiamat.a
  OUTPUTS := build

else ifeq ($(TARGET),nes_6502)
  CC := $(CL65)
  LINK := $(AR65)
  CFLAGS := -c -Oirs -t nes -I .
  CONFIG_MK := ../nes/config.mk
  include $(CONFIG_MK)
  DFLAGS := $(NES_DFLAGS)
  LFLAGS := r
  LIB := $(OUTDIR)/libtiamat.a
  OUTPUTS := build

else ifeq ($(TARGET),a26_elf)
  CC := $(ARM_CC)
  LINK := $(ARM_AR)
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
  # source grid for tiamat_test: wider and taller than the 7800 editor (40 x 24), so
  # anything the editor holds compiles here; rows include the end of input row.
  # REPL_BUFFER_ROWS is at most 32 (SOURCE_ROW_OFFSET) and REPL_BUFFER_COLS at most 127 (Cursor)
  DFLAGS := -D REPL_BUFFER_COLS=96 -D REPL_BUFFER_ROWS=32 $(if $(CHANNELS),-D MAX_CHANNELS=$(CHANNELS))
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
# rebuild objects when the platform size configuration (or the -D flags here) changes
$(OBJS) $(TEST_OBJS): $(CONFIG_MK) Makefile
# envelope.test.c builds its own copy of these for make test-env
$(OUTDIR)/envelope.test.o: envelope.c envelope_step.c
TOKEN_PARSE_NOTES_TEST := $(OUTDIR)/token_parse_notes_test
SCALES_TEST := $(OUTDIR)/scales_test
GAUNTLET_TEST := $(OUTDIR)/gauntlet_test
REPL_TEST := $(OUTDIR)/repl_test
ENVELOPE_TEST := $(OUTDIR)/envelope_test
# repl_test prints the editor buffer after each step; its golden depends on the host grid size
REPL_GOLDEN := ../../test/repl/repl_test.out

.PHONY: all build clean test tiamat_test
all: $(OUTPUTS)

$(OUTDIR)/%.o: %.c
	$(call require_tool,$(CC))
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) $(DFLAGS) -o $@ $< 

$(LIB): $(OBJS) 
	@mkdir -p $(dir $(LIB))
	$(LINK) $(LFLAGS) $(LIB) $^

# test objects go in OUTDIR too, so builds with different flags don't share them
$(OUTDIR)/%_test: $(OUTDIR)/%.test.o $(LIB)
	$(CC) $(TFLAGS) $< -L$(OUTDIR) -ltiamat -o $@

tiamat_test: $(OUTDIR)/tiamat_test

test: $(TESTS)
	$(TOKEN_PARSE_NOTES_TEST)
	$(SCALES_TEST)
	$(ENVELOPE_TEST)
	@$(GAUNTLET_TEST) > /dev/null || { $(GAUNTLET_TEST) | grep -v "^Running"; false; }
	@echo "gauntlet.test: PASS"
	@$(REPL_TEST) | diff -u $(REPL_GOLDEN) - > /dev/null || { $(REPL_TEST) | diff -u $(REPL_GOLDEN) - | head -40; false; }
	@echo "repl.test: PASS"

build: $(LIB)

clean:
	rm -rf $(OUTDIR)
