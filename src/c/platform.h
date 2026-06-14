#ifndef PLATFORM_H
#define PLATFORM_H

#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <limits.h>

extern int randint();

#ifdef __CC65__ 
#define __PACKED__
#else
#define __TRACK_ROW_STATUS__
#define __PACKED__ __attribute__((packed))
#endif

#define opcode_t uint8_t
#define token_t uint8_t
#define note_t uint8_t
#define timer_t uint16_t
#define MAX_TIME UINT16_MAX
#define index_t int16_t
#define stack_pointer_t int8_t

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
#define MAX_PROGRAM_SIZE 256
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