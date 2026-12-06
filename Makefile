PREFIX    = /usr/local
BINPREFIX = $(DESTDIR)$(PREFIX)/bin
VERSION   = 0.0.10
SERVER    = me@naheel.xyz

all: tty web
tty: build/main
web: build/web/.stamp

# VERSION above is the single source of truth: it feeds the C header, the
# web build (JS/CSS ?v= tags, service-worker cache id, package.json) and
# the Android versionName. build/.version only changes on disk when VERSION
# does, so everything depending on it rebuilds on a version bump and never
# otherwise (FORCE makes the check run every time; the cmp keeps the mtime).
build/.version: FORCE
	@mkdir -p build
	@printf '%s\n' '$(VERSION)' | cmp -s - $@ || printf '%s\n' '$(VERSION)' > $@

FORCE:

# Each part of the build lives next to the code it builds.
include core/core.mk
include clients/tty/tty.mk
include clients/web/web.mk
include clients/android/android.mk

# OTHERS ##############################################

clean-not-node:
	rm -rf build

clean: clean-not-node
	rm -rf node_modules package.json package-lock.json
	rm -rf clients/web/node_modules

.PHONY: FORCE clean clean-not-node install uninstall tty web web-check web-serve web-push android android-install
