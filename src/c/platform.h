#ifndef PLATFORM_H
#define PLATFORM_H

#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <limits.h>

extern uint8_t randbyte(void);

#ifndef __CC65__
#include <assert.h>
#define TIAMAT_ASSERT(expr) assert(expr)
#else
#define TIAMAT_ASSERT(expr) ((void)0)
#endif

#define TIAMAT_DEBUG(format, ...) //printf(format, __VA_ARGS__)

#ifdef __CC65__ 
#define __PACKED__
#else
#define __TRACK_ROW_STATUS__
#define __PACKED__ __attribute__((packed))
#endif

/* read a little-endian 16-bit value from the byte-packed IL stream.
   The 6502 has no alignment rules, so cc65 reads it directly; ARMv6-M faults on an
   unaligned halfword load, so elsewhere it is assembled from bytes */
#ifdef __CC65__
#define IL_READ16(p) (*((const uint16_t *)(p)))
#else
#define IL_READ16(p) ((uint16_t)(((const uint8_t *)(p))[0] | (((const uint8_t *)(p))[1] << 8)))
#endif

#define PARSE_STACK_SIZE 8
#define OPERATOR_STACK_SIZE (PARSE_STACK_SIZE * 5)
#define PARSE_TREE_SIZE 64
#define ACTIVATION_STACK_SIZE (MAX_CHANNELS * 8)

/* Configurable options, can be overridden via compiler -D flags */

#ifndef MAX_TOKEN_LEN
#define MAX_TOKEN_LEN 4
#endif
#ifndef MAX_ERROR_LEN
#define MAX_ERROR_LEN 32
#endif
#ifndef MAX_CHANNELS
#define MAX_CHANNELS 2
#endif
// envelope presets (env=, envelope.h); Enkidu turns them off until its driver plays them
// (plans/envelope_presets_plan.md), and keeps the envelope from before them
#ifndef ENVELOPE_PRESETS
#define ENVELOPE_PRESETS 1
#endif
// 1 where the platform has envelope_note/rest/cut in assembly (the 7800:
// src/a78/envelope_event.s), so envelope.c leaves out its C copies
#ifndef ENVELOPE_EVENTS_ASM
#define ENVELOPE_EVENTS_ASM 0
#endif
#ifndef MAX_PROGRAM_SIZE
#define MAX_PROGRAM_SIZE 512
#endif
#ifndef REPL_BUFFER_ROWS
#define REPL_BUFFER_ROWS 14
#endif
#ifndef REPL_BUFFER_COLS
#define REPL_BUFFER_COLS 36
#endif
#ifndef REPL_VIEWPORT_ROWS
#define REPL_VIEWPORT_ROWS 14
#endif
#ifndef REPL_BUFFER_SIZE
#define REPL_BUFFER_SIZE (REPL_BUFFER_COLS * REPL_BUFFER_ROWS)
#endif
/* source index bitmap: one bit per source cell, each row padded to whole bytes */
#define SOURCE_ROW_BYTES ((REPL_BUFFER_COLS + 7) / 8)
#define SOURCE_INDEX_SIZE (REPL_BUFFER_ROWS * SOURCE_ROW_BYTES)
#endif