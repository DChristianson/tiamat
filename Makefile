.PHONY: all build \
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

clean:
	rm -rf build
