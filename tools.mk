# External toolchain, shared by every Makefile in this repo.
#
# Each tool is looked up on PATH by default. To use a different install, either
#   - put overrides in local.mk next to this file (gitignored, see local.mk.example), or
#   - pass them on the command line: make CC65_BIN=/opt/cc65/bin DASM=/opt/dasm/dasm
# Paths in local.mk must be absolute, because this file is included from several directories.
#
# Required tools:
#   cc65  (cl65, ca65, ld65, ar65): a git build newer than the V2.19 release, which has no
#         atari7800 target. https://github.com/cc65/cc65
#   dasm  2.20.x: https://github.com/dasm-assembler/dasm
#   arm-none-eabi-gcc (with newlib): Arm GNU Toolchain, or Debian/Ubuntu gcc-arm-none-eabi
#   node  20 or newer: runs the ABC translator tests (scripts/run_abc_tests.mjs). No npm packages.
#   curl, unzip, shasum: `make site` downloads the pinned EmulatorJS bundle (emulatorjs.mk) with them.

TOOLS_MK_DIR := $(dir $(lastword $(MAKEFILE_LIST)))
-include $(TOOLS_MK_DIR)local.mk

# directories holding the tools; empty means use PATH
CC65_BIN ?=
ARM_BIN ?=

tool_path = $(if $(1),$(1)/)$(2)

CL65 ?= $(call tool_path,$(CC65_BIN),cl65)
CA65 ?= $(call tool_path,$(CC65_BIN),ca65)
LD65 ?= $(call tool_path,$(CC65_BIN),ld65)
AR65 ?= $(call tool_path,$(CC65_BIN),ar65)
DASM ?= dasm
ARM_CC ?= $(call tool_path,$(ARM_BIN),arm-none-eabi-gcc)
ARM_AR ?= $(call tool_path,$(ARM_BIN),arm-none-eabi-ar)
NODE ?= node
CURL ?= curl
UNZIP ?= unzip
SHASUM ?= shasum

# $(call require_tool,<command>) as a recipe line: fails with a pointer to the setup notes
require_tool = @command -v $(1) >/dev/null 2>&1 || { echo "$(1): not found. Install it, or set its location in local.mk (see tools.mk)" >&2; exit 1; }
