#ifndef PLAYBACK_CURSOR_H
#define PLAYBACK_CURSOR_H

/* scratch zone: two text headers, one cursor per channel, edit cursor, terminator.
   Must match PLAYBACK_ZONE_SIZE in repl_dll.s */
#define PLAYBACK_ZONE_SIZE (10 + 4 * MAX_CHANNELS + 4 + 2)

#define PLAYBACK_ROW_NONE 0xff

/* draw a cursor at each playing channel's source position; call after refresh_source_display() */
void refresh_playback_cursors(void);

#endif /* PLAYBACK_CURSOR_H */
