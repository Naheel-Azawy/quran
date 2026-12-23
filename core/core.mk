# core/core.mk -- the C library's inputs: the generated data and lookup
# tables (build/quran.json, lut.*, data.*) every client links or loads.
# Included by the top-level Makefile.

FLAGS_COMMON = -O3
#FLAGS_COMMON = -g
#FLAGS_COMMON += -fbounds-check
FLAGS = -Wall $(FLAGS_COMMON)

# Sources of the C library, for clients that compile it.
CORE_SRC = core/quran_core.c core/quran_printer.c
CORE_HDR = core/quran_defs.h core/quran_core.h core/quran_printer.h

# The generators' npm packages.
build-tools/node_modules/.stamp: build-tools/package.json
	cd build-tools && npm install --no-fund
	touch $@

build/quran.json: build-tools/gen-json.js data/source/quran-uthmani.txt \
		data/source/quran-simple-clean.txt data/source/quran-data.xml data/curated/sajda-words.txt \
		data/curated/sura-names-vocalized.txt data/curated/page-headers.txt build-tools/node_modules/.stamp
	mkdir -p build
	node build-tools/gen-json.js

# A stamp file, touched last, is used here (rather than checking
# build/lut.c/data.c/etc directly) so a single gen-c.js run is never
# second-guessed by comparing four separately-written outputs against
# each other -- and so this is safe under `make -j` too.
build/.gen-c.stamp: build-tools/gen-c.js build/quran.json data/curated/line_breaks_per_page.txt
	node build-tools/gen-c.js
	touch $@

build/lut.h build/data.h build/lut.c build/data.c build/text.bin: build/.gen-c.stamp

build/lut.o: build/lut.c
	gcc $(FLAGS) -c $< -o build/lut.o

build/data.o: build/data.c
	gcc $(FLAGS) -c $< -o build/data.o

