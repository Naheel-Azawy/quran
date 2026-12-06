# clients/tty/tty.mk -- the command line and terminal reader.
# Included by the top-level Makefile.

# The interactive reader (clients/tty/tui.c) reorders and shapes Arabic with
# libfribidi (Debian/Ubuntu: `apt install libfribidi-dev`; macOS: `brew
# install fribidi`), and so does the command line output. FRIBIDI=0 builds
# without it: text is then left in logical order, for a terminal that does bidi
# itself, same as passing -b. Changing FRIBIDI needs a
# `make clean-not-node` first, as make does not track it.
FRIBIDI ?= 1
ifeq ($(FRIBIDI),1)
TTY_CFLAGS = -DUSE_FRIBIDI $(or $(shell pkg-config --cflags fribidi 2>/dev/null),-I/usr/include/fribidi)
TTY_LIBS   = $(or $(shell pkg-config --libs fribidi 2>/dev/null),-lfribidi)
endif

build/version.h: build/.version
	mkdir -p build
	printf '#define QURAN_VERSION "%s"\n' $(VERSION) > build/version.h

# The English about text (about/about.en.txt, shared with the web build) is embedded in the binary.
build/about.c: build-tools/gen-about.js about/about.en.txt
	node build-tools/gen-about.js

build/main: $(CORE_HDR) $(CORE_SRC) build/version.h \
		build/lut.o build/data.o build/about.c clients/tty/main.c \
		clients/tty/tui.h clients/tty/tui.c clients/tty/bidi.h clients/tty/bidi.c \
		clients/tty/about.h clients/tty/about.c
	gcc $(FLAGS) $(TTY_CFLAGS) $(CORE_SRC) \
		build/lut.o build/data.o build/about.c clients/tty/main.c clients/tty/tui.c \
		clients/tty/bidi.c clients/tty/about.c -o build/main $(TTY_LIBS)
	strip build/main

install: build/main
	mkdir -p $(BINPREFIX)
	cp -f build/main $(BINPREFIX)/quran
	# quran_base was the binary behind the old wrapper script; drop a stale one
	rm -f $(BINPREFIX)/quran_base

uninstall:
	rm -f $(BINPREFIX)/quran_base $(BINPREFIX)/quran
