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

#ifndef __CC65__
#define TIAMAT_DEBUG(format, ...) //printf(format, __VA_ARGS__)
#else
#define TIAMAT_DEBUG(format, ...) //printf(format, __VA_ARGS__)
#endif

#ifdef __CC65__ 
#define __PACKED__
#else
#define __TRACK_ROW_STATUS__
#define __PACKED__ __attribute__((packed))
#endif

#define OPERATOR_STACK_SIZE 1024
#define PARSE_STACK_SIZE 8
#define PARSE_TREE_SIZE 128
#define ACTIVATION_STACK_SIZE MAX_CHANNELS * 8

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
#ifndef MAX_PROGRAM_SIZE
#define MAX_PROGRAM_SIZE 512
#endif
#ifndef REPL_DISPLAY_ROWS
#define REPL_DISPLAY_ROWS 14
#endif
#ifndef REPL_DISPLAY_COLS
#define REPL_DISPLAY_COLS 36
#endif
#ifndef REPL_BUFFER_SIZE
#define REPL_BUFFER_SIZE REPL_DISPLAY_COLS * REPL_DISPLAY_ROWS
#endif

#endif