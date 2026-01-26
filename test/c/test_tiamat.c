#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>
#include "tiamat.h"

#define MAX_OUT_BYTES 512

char *read_source_file(const char *filename, size_t *out_len) {
    FILE *f = fopen(filename, "rb");
    if (!f) return NULL;
    fseek(f, 0, SEEK_END);
    long fsize = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (fsize <= 0) {
        fclose(f);
        return NULL;
    }
    char *buf = (char *)malloc(fsize + 1);
    if (!buf) {
        fclose(f);
        return NULL;
    }
    size_t read_bytes = fread(buf, 1, fsize, f);
    fclose(f);
    if (read_bytes != (size_t)fsize) {
        free(buf);
        return NULL;
    }
    buf[fsize-1] = '\0'; // ensure null termination, overwrite eof
    if (out_len) *out_len = (size_t)fsize;
    return buf;
}

const char* _NOTES[] = {
    "c", "cs", "d", "ds", "e", "f", "fs", "g", "gs", "a", "as", "b"
};

int main(int argc, char *argv[]) {
    if (argc != 2) {
        fprintf(stderr, "Usage: test_tiamat <source_file>\n");
        return 1;
    }
    const char *filename = argv[1];
    size_t src_len;
    char *src = read_source_file(filename, &src_len);

    if (!src) {
        fprintf(stderr, "Error: could not read file %s\n", filename);
        return 1;
    }

    uint8_t out[MAX_OUT_BYTES];
    reset_context(src, out, MAX_OUT_BYTES);

    // compile
    while (compile_token() > 0);
    if (error_code != 0) {
        fprintf(stderr, "Error: %s\n", error);
        free(src);
        return 1;
    }

    for (size_t i = 0; i < output_queue_length;) {
        uint8_t c = output_queue[i++];
        if (c & 0x80) {
            if (c == 0x80) {
                int8_t speed = output_queue[i++];
                int8_t count = output_queue[i++];
                int8_t skip = output_queue[i++];
                printf("IL_CYCLE speed: %d, count: %d, skip: %d\n", speed, count, skip);
            } else if (c == 0xc0) {
                int8_t speed = output_queue[i++];
                int8_t count = output_queue[i++];
                int8_t skip = output_queue[i++];
                printf("IL_ALTER speed: %d, count: %d, skip: %d\n", speed, count, skip);
            } else if (c == 0xe0) {
                int8_t offset = output_queue[i++];
                printf("IL_POP offset: %d\n", offset);
            }
        } else if (c == 0) {
            printf("EVENT code: 0 = ~\n");
        } else {
            int n = c - 1;
            int octave = (n / 12) + 1;
            int note = n % 12;
            const char *note_char = _NOTES[note];
            printf("EVENT code: %d = %s%d\n", c, note_char, octave);
        }
    }

    free(src);
    return 0;
}
