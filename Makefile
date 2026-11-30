include tools.mk

.PHONY: all build check-tools test-golden \
	build-host build-a26-lib build-a78-lib \
	build-a26-elf build-a78 build-a26-demos build-tests \
	clean

all: build

build: build-host build-a26-lib build-a78-lib build-a26-elf build-a78 build-a26-demos build-tests

build-host:
	$(MAKE) -C src/c build

build-a26-lib:
	$(MAKE) -C src/c build TARGET=a26_elf

build-a78-lib:
	$(MAKE) -C src/c build TARGET=a78_6502

build-a26-elf:
	$(MAKE) -C src/a26_elf build

build-a78:
	$(MAKE) -C src/a78 build

build-a26-demos:
	$(MAKE) -C src/a26_demos all

build-tests:
	$(MAKE) -C src/c test

# report each external tool and confirm cc65 has the targets this repo builds for
check-tools:
	@echo "cl65: $(CL65)"; $(CL65) --version
	@for t in atari7800; do \
		test -d "$$($(CL65) --print-target-path)/$$t" || { echo "cc65 has no $$t target: it needs a git build newer than V2.19" >&2; exit 1; }; \
	done
	@echo "ca65: $(CA65)"; $(CA65) --version
	@echo "ld65: $(LD65)"; $(LD65) --version
	@echo "dasm: $(DASM)"; $(DASM) 2>&1 | head -1
	@echo "arm-none-eabi-gcc: $(ARM_CC)"; $(ARM_CC) --version | head -1

HOST_TARGET := $(shell uname -s | tr 'A-Z' 'a-z')_$(shell uname -m)

# golden-file regression suite against the host tiamat_test binary
test-golden: build-tests
	python3 scripts/run_tmt_golden_tests.py \
		--binary build/$(HOST_TARGET)/tiamat_test \
		--input-dir test/tmt --golden-dir test/golden --output-dir test/output

clean:
	rm -rf build
