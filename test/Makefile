CC ?= cc
INCLUDES = -I../src/c
BINS = test_tiamat repl_test

.PHONY: all debug release run clean

all: debug

debug: CFLAGS = -std=c11 -g -O0 $(INCLUDES)
debug: $(BINS)

release: CFLAGS = -std=c11 -O2 -DNDEBUG $(INCLUDES)
release: $(BINS)

test_tiamat: ../src/c/test_tiamat.c ../src/c/tiamat.c
	$(CC) $(CFLAGS) ../src/c/test_tiamat.c ../src/c/tiamat.c -o test_tiamat

repl_test: ../src/c/test_repl.c ../src/c/repl.c
	$(CC) $(CFLAGS) ../src/c/test_repl.c ../src/c/repl.c -o repl_test


clean:
	rm -f $(BINS)
