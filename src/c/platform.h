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
#define __PACKED__ __attribute__((packed))
#endif


/* Configurable buffer size; can be overridden via compiler -D flags */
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