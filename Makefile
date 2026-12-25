include tools.mk
include emulatorjs.mk
include onnx.mk

.PHONY: test-env all build check-tools test-golden test-scripts test-abc test-tia test-tia-sample \
	build-host build-host-5ch build-a26-lib build-a78-lib build-nes-lib \
	build-a26-elf build-a78 build-a26-demos build-nes build-tests site fetch-emulatorjs fetch-onnx \
	clean

all: build

build: build-host build-host-5ch build-a26-lib build-a78-lib build-nes-lib build-a26-elf build-a78 build-a26-demos build-nes build-tests

build-host:
	$(MAKE) -C src/c build

# tiamat_test with MAX_CHANNELS=5, as on the NES, for the 5-channel goldens
build-host-5ch:
	$(MAKE) -C src/c tiamat_test CHANNELS=5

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

build-nes-lib:
	$(MAKE) -C src/c build TARGET=nes_6502

build-nes: build-nes-lib
	$(MAKE) -C src/nes all

build-tests:
	$(MAKE) -C src/c test

# report each external tool and confirm cc65 has the targets this repo builds for
check-tools:
	@echo "cl65: $(CL65)"; $(CL65) --version
	@for t in atari7800 nes; do \
		test -d "$$($(CL65) --print-target-path)/$$t" || { echo "cc65 has no $$t target: it needs a git build newer than V2.19" >&2; exit 1; }; \
		test -f "$$($(CL65) --print-target-path)/../lib/$$t.lib" || { echo "cc65 has no $$t.lib: build it with make -C <cc65>/libsrc $$t" >&2; exit 1; }; \
	done
	@echo "ca65: $(CA65)"; $(CA65) --version
	@echo "ld65: $(LD65)"; $(LD65) --version
	@echo "dasm: $(DASM)"; $(DASM) 2>&1 | head -1
	@echo "arm-none-eabi-gcc: $(ARM_CC)"; $(ARM_CC) --version | head -1
	@echo "node: $(NODE)"; $(NODE) --version
	@echo "curl: $(CURL)"; $(CURL) --version | head -1
	@echo "unzip: $(UNZIP)"; $(UNZIP) -v | head -1
	@echo "shasum: $(SHASUM)"; $(SHASUM) --version

HOST_TARGET := $(shell uname -s | tr 'A-Z' 'a-z')_$(shell uname -m)

# tests of the Python scripts, and of the pitch tables they generate
test-scripts:
	python3 -m unittest discover -s scripts/tests
	python3 scripts/check_pitch_tables.py

# ABC <-> TIAMAT translator: spec cases, round trips and the compiler oracle (see test/abc/README.md)
test-abc: build-tests
	$(call require_tool,$(NODE))
	$(NODE) scripts/run_abc_tests.mjs --binary build/$(HOST_TARGET)/tiamat_test

# the TIA calibration ROM in Stellerator's worker (run headless in node), checked against the model in
# site/js/tia-calibrate.js
test-tia: build-a26-demos
	$(call require_tool,$(NODE))
	$(NODE) scripts/run_tia_calibrate_tests.mjs --rom build/a26_demos/calibrate_NTSC.a26

# the TIA sample converter (site/js/tia-sample.js): properties, goldens in test/tia_sample/, and conversions
# played by the player ROM (src/a26_demos/samplay.s) in Stellerator's worker, against the model
test-tia-sample: build-a26-demos
	$(call require_tool,$(NODE))
	$(NODE) scripts/run_tia_sample_tests.mjs --player build/a26_demos/samplay_NTSC.a26 \
		--codec-player build/a26_demos/samcodec_NTSC.a26 \
		--synth-player build/a26_demos/samsynth_NTSC.a26 \
		--mix-player build/a26_demos/sammix_NTSC.a26

# the 6502 envelope step (src/a78/envelope_step.inc) against the C one (src/c/envelope_step.c): the
# host envelope_test writes a script of envelope states and the C levels, src/a26_demos/envtest.s plays
# the 6502 step's levels for it, run in Stellerator's worker (headless, in node)
ENVTEST_DIR := build/envtest
test-env: build-tests
	$(call require_tool,$(CA65))
	$(call require_tool,$(LD65))
	$(call require_tool,$(NODE))
	@mkdir -p $(ENVTEST_DIR)
	build/$(HOST_TARGET)/envelope_test --envtest $(ENVTEST_DIR)
	$(CA65) -t atari2600 -I $(ENVTEST_DIR) -I src/a78 -l $(ENVTEST_DIR)/envtest.lst -o $(ENVTEST_DIR)/envtest.o src/a26_demos/envtest.s
	$(LD65) -C src/a26_demos/a26_ca65.cfg -m $(ENVTEST_DIR)/envtest.map -o $(ENVTEST_DIR)/envtest.a26 $(ENVTEST_DIR)/envtest.o
	$(NODE) scripts/run_env_tests.mjs --rom $(ENVTEST_DIR)/envtest.a26 --levels $(ENVTEST_DIR)/levels.json

# golden-file regression suite against the host tiamat_test binary (2 channels), then the
# 5-channel programs against the MAX_CHANNELS=5 build
test-golden: build-tests build-host-5ch test-scripts test-abc test-tia test-tia-sample test-env
	python3 scripts/run_tmt_golden_tests.py \
		--binary build/$(HOST_TARGET)/tiamat_test \
		--input-dir test/tmt --golden-dir test/golden --output-dir test/output
	python3 scripts/run_tmt_golden_tests.py \
		--binary build/$(HOST_TARGET)_5ch/tiamat_test \
		--input-dir test/tmt_5ch --golden-dir test/golden_5ch --output-dir test/output_5ch

# static web site: pages from site/, emulators from js/, ROMs from the build
SITE_DIR := build/site
# the examples for the ABC translator on the Tools page (site/js/translate.js lists them), which song
# links on the 7800 and Enkidu pages can also name (?song=examples/<file>)
SITE_EXAMPLES := test/abc/examples/lantern_street.abc test/abc/examples/karri.abc \
	test/abc/examples/frost_on_the_windowpane.abc \
	$(foreach T,1262_green_linnet_to 0625_angels_whisper_jw 1160_up_and_down_again_sf,test/abc/corpus/oneills/$(T).abc) \
	$(foreach T,00_korobeiniki 07_korobeiniki_2ch 02_entertainer 06_amen_break,test/tmt/example_$(T).tmt)
SITE_ROMS := build/a78_6502/tiamat.a78 build/a26_elf/tiamat_elf.a26 \
	build/a26_demos/samplay_NTSC.a26 \
	build/a26_demos/samcodec_NTSC.a26 \
	build/a26_demos/samsynth_NTSC.a26 \
	build/a26_demos/sammix_NTSC.a26 \
	$(foreach ROM,tiamat portamento keytest notetest freqsync calibrate,build/a26_demos/$(ROM)_NTSC.a26) \
	build/nes/enkidu.nes build/nes/inputtest.nes

# EmulatorJS and its FCEUmm cores for the Enkidu page: a release of DChristianson/libretro-fceumm,
# pinned by URL and SHA-256 in emulatorjs.mk, downloaded once into build/downloads
EMULATORJS_ZIP := build/downloads/$(notdir $(EMULATORJS_URL))
EMULATORJS_DIR := build/emulatorjs

$(EMULATORJS_ZIP):
	$(call require_tool,$(CURL))
	$(call require_tool,$(SHASUM))
	@mkdir -p $(dir $@)
	$(CURL) -fsSL -o $@.part $(EMULATORJS_URL)
	echo "$(EMULATORJS_SHA256)  $@.part" | $(SHASUM) -a 256 -c -
	mv $@.part $@

$(EMULATORJS_DIR)/.unpacked: $(EMULATORJS_ZIP)
	$(call require_tool,$(UNZIP))
	rm -rf $(EMULATORJS_DIR)
	mkdir -p $(EMULATORJS_DIR)
	$(UNZIP) -q $< -d $(EMULATORJS_DIR)
	touch $@

fetch-emulatorjs: $(EMULATORJS_DIR)/.unpacked

# onnxruntime-web and the SCNet model for the sample editor's separation, pinned by URL and SHA-256 in onnx.mk,
# downloaded once into build/downloads/onnx
ONNX_DL := build/downloads/onnx

$(ONNX_DL)/%:
	$(call require_tool,$(CURL))
	$(call require_tool,$(SHASUM))
	@mkdir -p $(dir $@)
	$(CURL) -fsSL -o $@.part $(if $(filter $(SCNET_FILE),$*),$(SCNET_URL),$(ORT_URL)/$*)
	echo "$(SHA256_$*)  $@.part" | $(SHASUM) -a 256 -c -
	mv $@.part $@

fetch-onnx: $(addprefix $(ONNX_DL)/,$(ORT_FILES) $(SCNET_FILE))

site: build-a26-lib build-a78-lib build-a26-elf build-a78 build-a26-demos build-nes fetch-emulatorjs fetch-onnx
	rm -rf $(SITE_DIR)
	mkdir -p $(SITE_DIR)/js $(SITE_DIR)/css $(SITE_DIR)/fonts $(SITE_DIR)/roms $(SITE_DIR)/assets $(SITE_DIR)/examples
	cp site/*.html $(SITE_DIR)/
	cp js/*.js js/*.LICENSE.txt site/js/*.js $(SITE_DIR)/js/
	cp -R $(EMULATORJS_DIR)/emulatorjs $(SITE_DIR)/js/
	mkdir -p $(SITE_DIR)/js/onnx $(SITE_DIR)/models
	cp $(addprefix $(ONNX_DL)/,$(ORT_FILES)) $(SITE_DIR)/js/onnx/
	cp $(ONNX_DL)/$(SCNET_FILE) $(SITE_DIR)/models/
	cp site/css/*.css $(SITE_DIR)/css/
	cp site/fonts/*.ttf $(SITE_DIR)/fonts/
	cp $(SITE_ROMS) $(SITE_DIR)/roms/
	cp $(SITE_EXAMPLES) $(SITE_DIR)/examples/
	# where the 7800 editor buffer lives, for the page's capture button
	printf '{"repl_storage":"%s","cols":%s,"rows":%s}\n' \
		"$$(sed -n 's/^_repl_storage  *\([0-9A-F]*\) .*/\1/p' build/a78_6502/tiamat.map | head -1)" \
		"$$(sed -n 's/.*REPL_BUFFER_COLS=\([0-9]*\).*/\1/p' src/a78/config.mk)" \
		"$$(sed -n 's/.*REPL_BUFFER_ROWS=\([0-9]*\).*/\1/p' src/a78/config.mk)" \
		> $(SITE_DIR)/roms/tiamat.a78.json
	# the Enkidu page loads enkidu.nes?v=<version>: EmulatorJS caches a ROM by URL, so a new
	# build needs a new URL. Also where its editor buffer is, for a capture button, and the
	# keyboard layout byte, which the page sets for the keyboard it plugs in
	printf '{"version":"%s","repl_storage":"%s","kbd_layout":"%s","cols":%s,"rows":%s}\n' \
		"$$($(SHASUM) build/nes/enkidu.nes | cut -c1-12)" \
		"$$(sed -n 's/^al \([0-9A-F]*\) \._repl_storage$$/\1/p' build/nes/enkidu.sym)" \
		"$$(sed -n 's/^al \([0-9A-F]*\) \._kbd_layout$$/\1/p' build/nes/enkidu.sym)" \
		"$$(sed -n 's/.*REPL_BUFFER_COLS=\([0-9]*\).*/\1/p' src/nes/config.mk)" \
		"$$(sed -n 's/.*REPL_BUFFER_ROWS=\([0-9]*\).*/\1/p' src/nes/config.mk)" \
		> $(SITE_DIR)/roms/enkidu.nes.json
	if [ -f assets/favicon.ico ]; then cp assets/favicon.ico $(SITE_DIR)/assets/; fi

clean:
	rm -rf build
