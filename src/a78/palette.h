#ifndef PALETTE_H
#define PALETTE_H

#include <stdint.h>

typedef struct {
    const char *var_name;
    uint8_t r;
    uint8_t g;
    uint8_t b;
    uint8_t ntsc_index;
    uint8_t pal_index;
} palette_color_match_t;

typedef struct {
    const char *theme_id;
    const char *theme_name;
    const palette_color_match_t *colors;
    uint8_t color_count;
} page_theme_palette_t;

#define PAGE_THEME_PALETTE_COUNT 16

void set_palette(uint8_t palette);

#endif /* PALETTE_H */
