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

#endif