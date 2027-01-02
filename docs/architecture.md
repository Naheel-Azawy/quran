# Architecture

One C library holds the Quran text and everything that depends on it. Three
clients use it: a command line and terminal reader, a web UI (the library
compiled to WebAssembly) and an Android app (the web UI in a WebView).

## Directories

    core/         the C library: text, search, index, page printer. No I/O.
    data/source/  third-party texts, see data-sources.md
    data/curated/ tables kept by hand, each file says where its lines come from
    about/        the about text, one .txt per language, shared by every client
    build-tools/  node scripts that turn data/ into C sources and JSON
    clients/tty/      CLI and terminal reader (links the library)
    clients/web/      web UI (the library as quran.wasm, plus JavaScript)
    clients/android/  WebView wrapper around the web build
    fonts/        how the me_quran font is patched and slimmed
    build/        generated, not committed

Each client has a `.mk` file with its build rules; the top-level `Makefile`
holds `VERSION` (the single source of truth for every client) and includes
`core/core.mk` and the four client files.

## Data flow

    data/source + data/curated
        |  build-tools/gen-json.js   (checks the tables against each other)
        v
    build/quran.json
        |  build-tools/gen-c.js
        v
    build/data.c, data.h, lut.c, lut.h
        |  linked with core/*.c
        +--> build/main                       (clients/tty)
        +--> build/web/quran.wasm             (clients/web, emcc)
                |  loaded by clients/web/src/engine/quran-engine.js
                v
        build/web/ (bundle.js, index.html, ...)
                |  copied into assets/
                v
        build/android/quran.apk               (clients/android)

A fact that reaches the reader, for example the sura named in a page header,
goes through every step: a line in `data/curated`, a check in `gen-json.js`, a
table in `data.c`, a function in `core/quran_core.c`, an export in
`quran-engine.js` and a use in `clients/web/src`. The CLI and the terminal
reader call the same C function.

## Search

`core/quran_search.c` finds text typed in the Uthmani or the modern spelling, with
or without marks. It does not simplify the text to one spelling. It reads the text and
the target as lists of letters that carry their possible readings (optional, also an alef, a
hamza on some seat) and matches the lists. The rules are in a table at the top of the file.
What was typed has to agree with the text, and is relaxed in steps only when nothing is found.
`make search-check` tests the rules on every aya, using `data/source/quran-simple-clean.txt`
as the modern spelling; run it after changing one. `quran_simplify_char()` is only for
showing text without marks.

## Web source layout

`clients/web/src` has four folders and a folder may only import from the ones
listed: `lib` (nothing), `components` (nothing outside itself), `engine`
(`lib`), `app` (all). `clients/web/check-layers.js` enforces it.

## Where the version lives

`VERSION` in the top-level `Makefile`. It reaches the C header
(`build/version.h`), `clients/web/package.json`, the `?v=` tags and the service
worker cache name (webpack), and the Android `versionName`. The Android
`versionCode` is fixed at 1 in `clients/android/android.mk`.
