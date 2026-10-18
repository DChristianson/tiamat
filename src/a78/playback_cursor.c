/*
 * Playback cursors for the 7800 display.
 *
 * Each text row is drawn from a "zone" display list (see repl_dll.s): two text headers,
 * the edit cursor header, and a terminator. There is no room in the zones for more
 * cursors, so a row that needs playback cursors is drawn from a scratch copy of its
 * zone with the playback cursor headers inserted, and the row's DLL entry is pointed
 * at the copy. refresh_source_display() resets every DLL entry each frame, so this
 * must run after it, and stale cursors vanish on their own.
 */
#include "repl.h"
#include "tiamat.h"
#include "playback_cursor.h"

/* zone layout, must match the TextZone macro in repl_dll.s */
#define ZONE_STRIDE          16  /* TextZone + NullHeader */
#define ZONE_TEXT_SIZE       10  /* two 5 byte text headers */
#define ZONE_TAIL_SIZE       6   /* edit cursor header + NullHeader */
#define CURSOR_HEADER_SIZE   4
#define CURSOR_WIDTH_1       31  /* 32 - width in bytes */
#define DLL_ENTRY_SIZE       3   /* offset, address hi, address lo */

#ifndef PLAYBACK_ZONE_ADDRESS
/* address MARIA uses to reach a scratch zone */
#define PLAYBACK_ZONE_ADDRESS(zone) ((uint16_t)(zone))
#endif

extern uint8_t zones[];
extern uint8_t display_lines[];
extern uint8_t playback_zones[MAX_CHANNELS][PLAYBACK_ZONE_SIZE];

static uint8_t playback_row[MAX_CHANNELS];
static uint8_t playback_col[MAX_CHANNELS];

/* append a cursor header for a channel, reusing the edit cursor's graphic */
static uint8_t *emit_cursor(uint8_t *dst, const uint8_t *edit_cursor, uint8_t ch) {
    dst[0] = edit_cursor[0];
    dst[1] = (uint8_t)((ch + 1) << 5) | CURSOR_WIDTH_1; /* palette 1 + channel */
    dst[2] = edit_cursor[2];
    dst[3] = playback_col[ch] << 2;                      /* 4 pixels per character */
    return dst + CURSOR_HEADER_SIZE;
}

void refresh_playback_cursors(void) {
    uint8_t ch;
    uint8_t row;
    uint8_t line;
    uint8_t i;
    uint16_t pos;
    uint16_t address;
    const uint8_t *src;
    uint8_t *zone;
    uint8_t *dst;
    uint8_t *entry;

    if (!test_mode(MF_PLAY)) {
        return;
    }

    /* locate each playing channel's cursor */
    for (ch = 0; ch < MAX_CHANNELS; ++ch) {
        playback_row[ch] = PLAYBACK_ROW_NONE;
        if (channel_playback_queue[ch] == 0) {
            continue;
        }
        pos = channel_playback_cursor[ch];
        row = 0;
        while (pos >= REPL_BUFFER_COLS) {
            pos -= REPL_BUFFER_COLS;
            ++row;
        }
        if (row < viewport_top_row || row > viewport_bottom_row || row >= REPL_BUFFER_ROWS) {
            continue; /* scrolled out of view */
        }
        playback_row[ch] = row;
        playback_col[ch] = (uint8_t)pos;
    }

    for (ch = 0; ch < MAX_CHANNELS; ++ch) {
        row = playback_row[ch];
        if (row == PLAYBACK_ROW_NONE) {
            continue;
        }
        /* a row shared with an earlier channel was already built by that channel */
        for (i = 0; i < ch; ++i) {
            if (playback_row[i] == row) break;
        }
        if (i < ch) {
            continue;
        }

        src = zones + (uint16_t)row * ZONE_STRIDE;
        zone = playback_zones[ch];
        dst = zone;
        for (i = 0; i < ZONE_TEXT_SIZE; ++i) {
            *dst++ = *src++;
        }
        /* src now points at the edit cursor header */
        for (i = ch; i < MAX_CHANNELS; ++i) {
            if (playback_row[i] == row) {
                dst = emit_cursor(dst, src, i);
            }
        }
        /* edit cursor goes last: it terminates the list when it is switched off */
        for (i = 0; i < ZONE_TAIL_SIZE; ++i) {
            *dst++ = *src++;
        }

        line = row - (uint8_t)viewport_top_row;
        entry = display_lines + (uint16_t)line * DLL_ENTRY_SIZE;
        address = PLAYBACK_ZONE_ADDRESS(zone);
        entry[1] = (uint8_t)(address >> 8);
        entry[2] = (uint8_t)address;
    }
}
