# clients/web/web.mk -- the web UI: quran.wasm (emcc) plus the webpack build.
# Included by the top-level Makefile.

# The quran_* / swprint_page functions JS calls are exported by marking them
# QURAN_API in the headers (EMSCRIPTEN_KEEPALIVE, see core/quran_defs.h), so
# they are not listed here. Only libc's malloc/free are, as they are not ours
# to annotate.
EMCC_FLAGS = -Wall $(FLAGS_COMMON) -DUNDER_WASM -s STANDALONE_WASM=1 -s EXPORTED_FUNCTIONS="['_malloc', '_free']" -s EXPORTED_RUNTIME_METHODS=[] --no-entry

# The wasm binary is built straight into build/web/ independently of the
# webpack build below; the two share that output directory but neither
# manages the other's files (webpack's `clean` is off for exactly this
# reason -- see clients/web/webpack.config.js).
build/web/quran.wasm: $(CORE_HDR) $(CORE_SRC) build/lut.c build/data.c
	mkdir -p build/web
	emcc $(EMCC_FLAGS) $(CORE_SRC) \
		build/lut.c build/data.c \
		-o build/web/quran.wasm

# package-lock.json is not committed, so `npm install`, not `npm ci`: it takes
# the newest versions that package.json allows on a first install.
clients/web/node_modules: clients/web/package.json
	cd clients/web && npm install --no-fund
	touch clients/web/node_modules

# webpack builds the rest of the web UI (JS bundle, HTML, CSS, manifest,
# remaining res/ files, fonts, service worker, and a fresh version marker
# for it) and writes it all directly into build/web/, alongside
# quran.wasm above.
#
# Freshness is tracked via this stamp file -- touched strictly *after*
# `npm run build` returns -- rather than by comparing one particular
# emitted file (index.html) against the source tree directly. If
# webpack's own build ever touches something under clients/web/src or
# clients/web/public as a side effect (a version marker, a copy step,
# whatever), that would otherwise make the source look newer than the
# target on the very next invocation and force an endless rebuild; the
# stamp can't lose that race since it's always written last.
# icons/ic_base.svg is listed because webpack renders the icon PNGs and the
# manifest from it (PwaManifestPlugin), again whenever the SVG is newer.
build/web/.stamp: build/web/quran.wasm build/.version \
		clients/web/node_modules clients/web/webpack.config.js icons/ic_base.svg \
		$(shell find clients/web/src clients/web/public about -type f)
	cd clients/web && QURAN_VERSION=$(VERSION) npm run build
	touch $@

# Checks that clients/web/src keeps its layering (see check-layers.js).
web-check:
	node clients/web/check-layers.js

web-serve: web
	cd build/web && python3 -m http.server 9000

web-push: web
	cd build/web && rsync --progress -r ./* $(SERVER):/srv/http/quran/
