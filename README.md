# Quran

A minimal Quran for the command line, the terminal, the web and Android. The
core is C; the web UI is JavaScript on top of the same C code compiled to
WebAssembly; the Android app is a small Java wrapper around the web UI.

## Build

    make install                          # terminal reader, installs `quran`
    make web                              # build/web/
    make web-serve                        # serve it on :9000
    make web-push SERVER=me@example.tld   # copy it to a server
    make android ANDROID_DEBUG=0          # build/android/quran.apk
    make android-install ANDROID_DEBUG=0
    make web-check                        # layering of clients/web/src

## Layout

    core/         C library (text, search, index, page printer)
    data/         source texts and hand-kept tables
    about/        about text (en, ar), shared by every client
    build-tools/  data -> JSON -> C generators
    clients/      tty, web, android, stm32f4 (BlackPill over a UART)
    fonts/        the me_quran font patch
    docs/         architecture.md, data-sources.md

Start with `docs/architecture.md`.

## Dependencies

- `gcc`, `node` 20.9 or newer (with `npm`); the Android icon step needs 22.12
  or newer
- `emcc` for the web build
- `fribidi`, optional for the terminal reader
- `fzf`, optional for the terminal reader
- Android SDK command-line tools, optional for Android
- Python with `fonttools`, `uharfbuzz`, `numpy`, `scipy`, `pillow`, `brotli`, only to rebuild the font

## License

GPL-3, see `LICENSE`. Data and font licences are in `docs/data-sources.md`.
