# Quran Reader — web UI (`clients/web`)

This directory is the web front-end of the Quran project. It's built by
webpack and is normally driven by the **top-level Makefile**, not run
standalone — see `web`, `web-check`, `web-serve` and `web-push` in `web.mk` (included by the top-level `Makefile`).

## Audio sources

Two sources, selected in the settings (default mp3quran.net, whose CORS headers are untested, so a browser that is refused shows the "couldn't reach" message and the user can pick everyayah; the choice is remembered, and so is the reciter for each source):

* **everyayah.com** (per ayah). One small file per ayah. Auto-advance preloads the next file into a second player and crossfades; silence skipping decodes the file to find where sound ends (needs CORS; see below).
* **mp3quran.net** (whole sura, API v4). `GET /recitations/{code}/surahs/{n}` gives the file URL; `.../ayah-timings` gives `[ayah, start_ms, end_ms]` rows. Ayah 0 is the basmalah recited before ayah 1 (kept as the start of the first ayah) and -1 the istiadhah (ignored). A response is used only if it has each of the sura's ayahs once, in time order, and is not marked incomplete (`analyzeTimings`). One quirk of the real data is tolerated: an ayah listed twice in a row (seen for 2:219 with al-Shatri and 2:70 and 2:219 with al-Muaiqly) is merged into one ayah from the first start to the last end. A run of ayahs listed again later is a repetition inside the recording (al-Ajamy's file repeats 4:40 to 4:42): each ayah keeps the start and end of its first occurrence for jumping and for stopping after it, and the repetition is kept as extra time-ordered segments (`segAya`/`segStart`), so the highlight follows the audio and goes back to 4:40 when it is recited again. A repetition that is out of time order is refused. Any other problem is refused, logged with the reason, and the reason is appended to the error message. Choosing an ayah seeks to its start; a 50 ms timer maps the position to an ayah and moves the highlight. With auto-advance off, playback stops where the chosen ayah ends. At the end of a file the next sura's file is loaded, which is a cut, not a crossfade. Silence skipping does not apply (the timings already give the ends). Reciters are Hafs murattal recordings of the whole Quran that have ayah timings (codes in `audio.js`).

### Progress

A recitation request shows an indeterminate bar until sound starts (the `playing` event; the Android slot emits it when the player really starts), is cleared on pause, error and stop. Downloads (audio and tafsir) show a determinate bar in their row and in the main view, so they stay visible when the page is closed. Audio downloads report bytes from the host (`__nativeFileProgress`, at most five times a second; the overall bar is finished suras plus the part of the current file). Tafsir downloads count files (n of 114). A tafsir lookup shows an indeterminate bar. While audio plays, the menu's play button slowly fades its colour (`play-pulse` on `.is-playing`, disabled under reduced motion).

alquran.cloud (cdn.islamic.network) was removed as unreachable, together with the global ayah numbering it needed.

On Android, "Manage downloaded recitations" (Listen section of the settings) stores each sura as `audio/<reciter>_<rN>/<n>.mp3` plus `<n>.json` (the parsed timings, written last; its existence means the sura is complete). The host checks the byte count against the API's `bytes` and the SHA-256 against its `sha256` when the API provides them; the API often returns both as null, in which case only the Content-Length check applies. Cancel stops after the file in progress. A downloaded sura plays from its local path with no network at all.

Untested: the mp3quran API's CORS headers and terms of use (browser playback needs `Access-Control-Allow-Origin` on both the API and the file hosts; Android is not subject to it), real devices, and sha256/bytes handling against a real response that carries them.

## How it fits into the top-level build

```
make web
```

does, in order:

1. Builds `quran.wasm` straight into `build/web/quran.wasm` via `emcc`
   (the Makefile's own rule — nothing here touches this file).
2. Runs `npm install` in this directory if `package.json` changed.
   `package-lock.json` is not committed, so a fresh checkout takes the newest
   versions that `package.json` allows. A lock file left in your checkout
   keeps the versions it lists; delete it to move to newer ones.
3. Runs `npm run build` here, which invokes webpack. Webpack writes
   `index.html`, `bundle.js`, `style.css`, `sw.js`, `version`, and
   `res/` (manifest, icons, fonts, the tafsir edition list) directly
   into that same `build/web/` directory, alongside `quran.wasm`.

The two build steps share `build/web/` but neither manages the other's
files — webpack's `clean` is intentionally off so it never deletes
`quran.wasm`.

You can also run webpack directly from here for iterating on the UI
(the wasm file needs to already exist in `build/web/` from a previous
`make web`, or copied there manually, for the app to actually load):

```sh
npm install
npm run build       # -> ../../build/web/
npm run watch       # rebuild on change, no server (serve build/web/ yourself)
```

## Getting the missing assets

A few binary assets referenced by the app aren't part of this source
tree — copy them into `public/res/` before building:

```
public/res/icon.png
public/res/icon144.png
public/res/header.svg
public/res/aya.svg
public/res/editions.json
public/res/fonts/me_quran.woff2   (and the other font files style.css expects)
```

(`quran.wasm` is *not* one of these — it's built by the Makefile
directly into `build/web/`, see above.)

## Source layout

All application code lives in `src/` as ES modules and is bundled by
webpack into a single `bundle.js`. `src/` has four folders, and a folder may
only import from the ones to its right in this list:

- `lib/` has no imports: the bridge to the native app (`native-bridge.js`) and string helpers (`text-utils.js`).
- `components/` has no imports from the rest of the project, so each file can be lifted out into another project: the swipeable pager (`viewpager.js`) and pinch zoom (`pinch-zoom.js`).
- `engine/` imports `lib/` only: it turns `quran.wasm` into pages and the index (`quran-engine.js`, `wasm-loader.js`, `quran-index.js`, `render.js`, `fit.js`, `layout.js`).
- `app/` imports from all of them: the entry point (`app.js`) and everything the user sees besides the page.

`node check-layers.js` (`make web-check`) fails if an import breaks this or points at a missing file. `sheet-gesture.js` is in `app/`, not `components/`, because it imports the panels and the sheet. Each file owns one concern:

| File | Responsibility |
|---|---|
| `app/app.js` | Entry point — boots everything and wires the modules together |
| `app/icons.js` | The small UI-chrome SVG icons, injected into `data-icon` elements |
| `engine/wasm-loader.js` | Generic emscripten-style wasm loader |
| `engine/quran-engine.js` | Bridges to `quran.wasm`: page text, ayah text, full-text search |
| `engine/quran-index.js` | Builds and holds the sura/page/ayah index derived from the engine |
| `engine/render.js` | Turns one page of engine output into the on-screen markup |
| `engine/fit.js` | Measures each line in a hidden probe and fits it to the page width (tatweel, word spacing, squeeze) |
| `engine/layout.js` | Page-width configuration (`pageTextEm` etc.), URL/storage overrides, `quranLayout` console API |
| `app/recovery.js` | Start-up watchdog and reset of service workers and caches if loading fails |
| `components/viewpager.js` | The swipeable pager widget; each group sits in a `.vp-cell` whose gap (`--vp-gap`, 20px in `style.css`) and divider line show only while swiping. Only the visible group is rendered synchronously; the neighbours are built one per idle slice after a slide settles, a new swipe can grab a slide that is still animating, and a quick flick turns the page even when short |
| `lib/highlight.js` | Marks the matched part of a search result without breaking the joined letters |
| `app/navigation.js` | Sura index list, jump to a page or an aya (`2:255`, `البقرة 255` in the menu search box), and search UI |
| `app/audio.js` | Recitation playback: servers/readers; per-ayah mode (everyayah: crossfaded auto-advance, early advance at trailing silence) and whole-sura mode (mp3quran: seek by timings) |
| `app/about.js` | About page: loads `about/about.<lang>.txt` (copied from the top-level `about/` by webpack, listed in `sw.js`), builds headings, paragraphs and notices, turns web addresses into links |
| `app/audio-sura.js` | mp3quran API v4: sura plan (file URL plus ayah timings), validation, `ayaAtMs`; prefers a downloaded copy |
| `app/activity.js` | Progress bars: `startActivity/updateActivity/endActivity` draw thin bars at the top of the screen (above the panels, outside the sheet because `position:fixed` inside a transformed sheet is relative to the sheet); `makeProgressBar()` for list rows |
| `app/audio-offline.js` | Android only: "Downloaded recitations" page; per-sura and download-all queue |
| `app/silence.js` | Decodes an aya's mp3 (Web Audio) and finds where sound ends; tuning constants at the top of the file |
| `app/tafsir.js` | Tafsir/translation servers, server failover, edition list, edition picker panel |
| `app/tafsir-offline.js` | Whole-book offline copies of a tafsir edition (Android only) |
| `app/consent.js` | The "connect to an external server?" confirmation dialog |
| `app/panels.js` | Overlay-panel chrome (open/close, cross-fade between panels inside the shared `#sheet`), theme, and page sizing |
| `app/notes.js` | Notes: noted ayas (newest first, with an optional typed text) stored as JSON under `quran-bookmarks` (the key kept from when they were bookmarks) via the `storage` interface in `native-bridge.js`; marks them on the page (`.aya.noted`); the notes panel, which also lists the pages with handwriting; the aya sheet's Note button and text field |
| `app/sketch.js` | Handwriting: one transparent canvas per page, the pen, highlighter and eraser, undo, stylus detection, the menu's drawing row and the floating bar |
| `app/sketch-store.js` | What sketches take on disk: stroke codec, path simplification, one key per page, the index, the size limits |
| `app/tips.js` | First-run tips overlay (also under Settings > How to use) |
| `app/sheet.js` | `#sheet` height morphing and drag offsets |
| `app/sheet-gesture.js` | Portrait-phone gestures: swipe up on the reader opens the menu, swipe down on the sheet closes it; the sheet follows the finger and settles by distance and velocity |
| `lib/text-utils.js` | Small shared string helpers (Arabic digits, header parsing, etc.) |

`public/` holds everything that isn't a JS module:

- `index.html` — a template; `IndexHtmlPlugin` in `webpack.config.js` adds the
  bundle's `<script>` tag and the `?v=` tags
- `style.css` — served from the site root (`build/web/style.css`)
- `sw.js` — the service worker; loaded directly by the browser
- `res/` — manifest, icons, fonts, and the tafsir edition list; copied
  verbatim to `build/web/res/`

`quran.wasm` is deliberately **not** under `public/` at all — it's a
build artifact of the C/emscripten toolchain, produced straight into
`build/web/` by the top-level Makefile.

## Page fitting and layout configuration

The C printer returns each line unjustified, plus a per-line plan from
`quran_line_plan` (share of page width, tatweel insertion slots). Because
the font is proportional, `fit.js` measures candidate lines in a hidden
probe (100 px font, results in em), chooses a tatweel count within a
tatweel budget, and sets the remainder as exact per-line `word-spacing`.
A line wider than the page even unstretched is squeezed with
`transform: scaleX` (planned squeeze limited by `maxSqueeze`). After insertion
into the DOM, `verifyPage` measures every line again at the real font size,
the already squeezed ones included, and squeezes (up to `maxSqueezeHard`) or
relaxes it, so a platform that draws the text wider than the probe measured
does not cut off the end of a line. Every line is a
block `<span class="ln">`; an aya spanning several lines is several
fragments sharing `data-sura`/`data-aya` (hover, blink and playback
highlighting apply to all fragments).

The page text width is in em, so the shape does not depend on font size.
Defaults: `pageTextEm` 25.3, `maxSqueeze` 0.05, `fitSlackEm` 0.1,
`maxTatweelPerSlot` 3, `tatweelShare` 0.8. Precedence: URL parameters,
then local storage key `quran-layout`, then defaults.

| URL parameter | Setting |
|---|---|
| `?em=26.4` | `pageTextEm` (26.4 needs no squeeze at all; 25.3 squeezes at most a few lines by under 5%) |
| `squeeze=` | `maxSqueeze` |
| `hard=` | `maxSqueezeHard`, the most `verifyPage` may squeeze a line that would otherwise be cut off (default 0.25) |
| `slack=` | `fitSlackEm` |
| `tatweel=` | `maxTatweelPerSlot` |
| `share=` | `tatweelShare` |
| `pad=` | `pagePaddingEm`, padding around the text block (default 1) |
| `narrow=0` | switch off the narrow-window profile below |
| `fitdebug=1` | log the per-line fit with `console.table` |

Narrow windows (at most 600 px wide when the page loads, such as a phone held
upright) start from a compact profile: `pageTextEm` 25, `pagePaddingEm` 0.4,
`maxSqueeze` 0.10. The font size there is set by the page width, so this gives
about 8% larger text; the few widest lines of the book (about 0.5% of all
lines) are squeezed up to 10%. Stored and address-bar values override it.
The page border is dropped by a media query (at most 600 px wide, one page), so
it follows the window live: a phone turned sideways, or a two-page spread, has
the border back.

Console: `quranLayout.set({pageTextEm: 26.4})` (stores and reloads),
`quranLayout.reset()`, `quranLayout.get()`.

## Interface

The reader view holds only the page, and whatever the reader has drawn on it (see Notes and handwriting). Nothing else is drawn on top of page text.

- **Desktop / landscape:** a round menu (hamburger) button in the top corner of the side margin, previous/next arrows at the sides, and while audio plays a small vertical pill in the opposite margin.
- **Phones ("sheet mode", see `sheet.js` and the `sheet mode` media queries in `style.css`):** no buttons. A slim handle on the bottom edge opens the menu, as does a swipe up anywhere. The audio pill shows for a few seconds whenever playback starts, pauses or stops; the menu's Listen row always has the same controls, and the handle turns accent-colored while audio plays.
- **Menu:** search, position slider, Listen, the drawing row (Draw switch, pen, highlighter, eraser, colours), and the buttons Index, Notes, Settings.
- **Aya sheet (tap or long-press an aya):** the aya text and three actions: Listen from here, Note (toggle: the aya is highlighted on its page and listed in the Notes panel; a text field appears for a note typed on the keyboard), Tafsir (one tap shows the last-used edition, tap again to hide; it stays on while stepping through ayas), Copy.
- **Settings:** one list: theme, diacritics, language; reciter, audio server, auto-advance, skip trailing silence; tafsir edition and servers; "How to use".
- **First run:** a three-line tips card, shown once.

All panels live in one `#sheet` element: a bottom sheet in sheet mode, a centered dialog elsewhere. Switching panels cross-fades them and animates the sheet height. Pull-to-refresh is disabled, page text is not selectable on touch screens, and a long press opens the aya sheet exactly like a tap.

Back button: every panel switch pushes one history entry; back steps through them in order, and closing unwinds all of them (see `panels.js`).

## Notes and handwriting

The Notes panel lists two kinds of entry, newest first: an aya that was noted (tap the aya, then Note) and a page that has handwriting. A tap on an entry goes to the aya (and blinks it) or to the page; the x deletes it.

- **Noted aya:** highlighted on the page (`.aya.noted`, set by `notes.applyMarks` on every page the pager builds and again on every change). The text field in the aya sheet is saved 0.4 s after typing stops, on blur, when another aya is shown and when the page is hidden. At most 1000 characters. The edit button of a list entry opens the aya sheet.
- **Handwriting:** the Draw switch in the menu lets a finger or the mouse draw; a stylus always does. While drawing is on, a bar at the top has undo, the three tools, the colours and (for the switch) Done. A second finger starts a pinch zoom instead of a stroke, and drawing works on a zoomed page. The eraser removes whole strokes. Undo covers the current page, up to 50 steps.
- **Stylus:** `PointerEvent.pointerType === "pen"`, hover included, turns drawing on; it turns off 1.2 s after the pen reports leaving, or 4 s after its last event (devices without hover events never report leaving). A pen tap that moves less than 4 px is not a stroke: it opens the aya like a finger tap. The pen's eraser end (`button 5`) erases.
- **Touch handling:** the pager, the pinch zoom and the sheet gestures read touch events, which pointer events cannot cancel. A capture listener on the window stops the touches of a stroke before they reach them (`swallowTouch` in `sketch.js`).
- **Rendering:** a stroke is stored relative to its page box, so sketches follow resizes, spreads and zoom. The canvas is redrawn at the zoom level once a pinch settles. On the white and paper themes the canvas blends with `multiply`, so the text stays black through a highlighter stroke.
- **Storage:** page `n` is under `quran-sketch-<n>` and `quran-sketch-index` lists `{page: {n: characters, t: time}}`. A stroke is simplified (Ramer-Douglas-Peucker, 1.4 units of a 4096 grid) and written as deltas in a base-64 variable-length code: about two characters per point and 200 to 500 per hand-drawn stroke. A page may hold 60,000 characters and all pages together 1,500,000, about a third of the 5 million a browser gives an origin. A stroke over a limit is refused with a message and nothing is changed; so is a write the browser rejects. SharedPreferences (Android) has no such limit but rewrites its whole file on every change, which the cap also keeps small. `storage.removeItem` is new in `native-bridge.js`; `AndroidBridge.storageRemove` backs it (an older app build stores an empty value instead, which is read as nothing).
- **Not done:** pressure-sensitive width, an eraser for part of a stroke, redo, and syncing between devices.

## Updates, caching and recovery

`public/sw.js` keeps one cache per build (its name is replaced at build time,
so every build has different `sw.js` bytes and the browser installs it by
itself). A build's files are cached together and only if every one arrived
intact; otherwise the install fails and the previous build keeps working.
Files are looked up in the current build's cache only, never across builds.
A new build takes over immediately and `app.js` reloads the page once, so a
phone never runs a new bundle against an old `quran.wasm`. Requests with a
`Range` header, other origins and non-GET requests are left to the browser.

`src/app/recovery.js` is the way out if start-up still fails (an exception, or no
answer within 30 s): it removes the app's service workers and caches, never the
reader's settings or position, and reloads once. If that fails too, the page
shows the error and a "Try again" button. A stored page number that is not a
valid page starts the book at page 1.

Server side: serve `sw.js` and `index.html` with `Cache-Control: no-cache`, and
make sure a missing file answers 404 rather than the HTML page of a catch-all
route (the service worker rejects an HTML answer in place of a `.js`/`.wasm`).

## Caching / versioning

Every `npm run build` generates a unique version string (this package's
`version` field + the build timestamp), substituted into `sw.js` as the cache
name. Because that changes the bytes of `sw.js`, the browser installs the new
service worker by itself (see "Updates, caching and recovery" above), so a new
`make web` is picked up without bumping a version number by hand. The same
string is still written to `build/web/version` for reference; the service
worker no longer polls it.

## Silence skipping

With auto-advance on, each aya's mp3 is decoded off-screen and the end of audible sound is located (RMS windows against a threshold relative to the file's peak). The next aya starts, crossfaded, 0.15 s after that point instead of at the file's end. Setting: `quran-skipsilence` (default on).

Reading audio bytes from a browser needs `Access-Control-Allow-Origin` on the audio server. Without it, analysis fails, a console warning is logged once, and playback falls back to the file's real end. On Android the bytes come through `AndroidBridge.fetchBytes`, which bypasses CORS.

## Sajda line

The printed Mushaf draws a line over the words that call for a prostration, on the aya that ends with the ۩ sign or on an earlier one of the same sura. `data/curated/sajda-words.txt` lists the lines (aya, first and last word); `gen-json.js` checks that every sajda of `quran-data.xml` has one, and `gen-c.js` writes them into `quran.sajda_lines`. `quran_sajda_span` returns the range for an aya, `render.js` wraps those words in `.sajda` (a thin background line, see `style.css`). The terminal UI and CLI do not draw it. The aya sheet is unchanged.

## Aya markers outside the page

The me_quran font draws the `﴿n﴾` glyphs poorly at UI sizes, so text outside the page does not use them. `render.js` exports `ayaRef(suraName, aya)`, which returns the sura name followed by the same SVG marker used on the page (`.aya-marker.aya-marker-inline`, sized in `em` from the surrounding text and without the page's `scaleY` correction). It is used by the search and aya-jump results, the aya panel title, the bookmark list and the menu audio strip. Attributes, tooltips and the Android now-playing text stay plain text: `name number`.

## Vocalized sura titles

The page header and the sura banner show the sura name with vowel marks and the word "sura" with marks (`سُورَة ٱلْفَاتِحَة`). The names come from `data/curated/sura-names-vocalized.txt` (source and licence are in its header). The path is `build-tools/gen-json.js` (`nameVocal`, `suraWord`, and a check that the consonants equal the plain name in `quran-data.xml`) → `build-tools/gen-c.js` (`sura_names_vocal`, `sura_word`) → `quran_sura_title()` in `quran_core.c` → `engine.suraTitle()` → `suraTitles[]` in `quran-index.js` → `render.js`. Lists, search and the audio label keep the plain `suraNames`, because search matches against them. `quran.wasm` must be rebuilt: the engine now requires the `quran_sura_title` export.

## Holding an arrow key

Part of `viewpager.js`, which has no dependencies on the rest of the app. With `keyboard: true` the pager handles the arrow keys itself (`keyboardGuard(event)` returns true to ignore a key; `scrubLabel(page)` gives the text of the cover). A single press turns the page as before. A held key (`event.repeat`) or a press within `ViewPager.SCRUB_FAST_MS` (200 ms) of the previous one is a fast step: the pager is left alone and a cover with the target page's label is shown. The page is built once, on key release or `ViewPager.SCRUB_SETTLE_MS` (250 ms) after the last step. The cover takes its colors from `--vp-scrub-bg`, `--vp-scrub-fg` and `--vp-scrub-accent` (`Canvas` and `CanvasText` when unset). Page buttons and swipes are not covered. `destroy()` removes the listeners and the cover.

## Page header: sura and juzu

The top header names the sura and the juzu the printed Madinah Mushaf names, which are not always those of the page's first aya. A page that holds several suras names the one with most text lines (the earlier one on a tie); a juzu that starts or ends inside a page is named when it holds most of the page. `data/curated/page-headers.txt` lists the 53 pages where this needs a line (its header explains how the lines were found and how sure they are). The path is `build-tools/gen-json.js` (`pageHeaders`, which fails the build if a page that needs a line has none or a line names a sura or juzu that is not on the page) → `build-tools/gen-c.js` (`page_header_sura`, `page_header_juzu`) → `quran_page_header_sura()` / `quran_page_header_juzu()` in `quran_core.c` → the printed header line (`quran_printer.c`, which `render.js` parses) and `engine.pageHeaderSura()` → `suraOfPage[]` in `quran-index.js`, which the status line, the scrub label and the active row of the index use. The terminal UI marks the same sura in its index. Where the print names several suras (pages 591 and 595 to 604) only the first is shown. `quran-data.xml` now starts juzu 4 at 3:92, the first aya of page 62 in the print (Tanzil and Wikipedia say 3:93). `quran.wasm` must be rebuilt: the engine now requires the `quran_page_header_sura` export.

## Pinch zoom

`pinch-zoom.js` replaces the browser's pinch zoom, which is off: `index.html` sets `maximum-scale=1.0, user-scalable=no`, `.pager-wrap` has `touch-action: none`, iOS gesture events are cancelled, and the Android `WebView` has zoom support disabled. The module has no dependencies (see the comment at its top for the options). In `app.js` it scales the visible page (`vp.currentCell()`) inside `#output`, up to 4x. Two fingers scale and move the page about the point between them; with the page zoomed, one finger moves it. Touches that the zoom handles never reach the page swipe or the menu swipe (capture-phase listeners), and a swipe the first finger had started is dropped (`vp.cancelSwipe()`). Releasing below 1.02x snaps back to 1x, which gives swiping back. Turning the page, resizing and Escape reset the zoom. A trackpad pinch (ctrl + wheel) zooms and the plain wheel moves a zoomed page. Panels and the rest of the UI do not zoom.

## Tafsir: failover and offline copies

**Servers.** `TAFSIR_SERVERS` in `app/tafsir.js` lists the mirrors of spa5k/tafsir_api in failover order: jsDelivr (`cdn`, `fastly`, `gcore` hostnames) and raw.githubusercontent.com. GitHack, Statically and Gitloaf were removed after they stopped answering. A saved choice of a removed server falls back to the first entry. The jsDelivr hostnames were fetched successfully from the build environment; browser CORS behaviour of the `fastly` and `gcore` hosts was not tested here.

**Failover (browser and Android).** Every tafsir request, whether one ayah or a file of a full download, goes through `requestWithFailover` in `app/tafsir.js`. When the selected server fails (network error, HTTP status other than 404, unreadable body), the app proposes the next server not yet tried, preferring servers the user has already approved, and asks in the consent dialog: "No", "Try this server", "Try, and don't ask again". Accepting counts as consent for that server for the session. The server that answers becomes the selected one. "Don't ask again" is stored under `quran-tafsir-failover-auto` and makes later failovers silent. A 404 is not a failure; it means the edition has no text for that ayah. Dialogs are queued, so parallel requests never overwrite each other's question.

**Offline copies (Android only).** The tafsir section of the settings ends with a "Manage downloaded books" link (hidden in a browser) that opens the Tafsir books page (`app/tafsir-offline.js`). It lists every edition by language, with a filter and a "Downloaded" section on top; each row has Download, Cancel, Resume or Delete. The unit is the whole book: 114 surah files fetched one after another from the selected server into `filesDir/offline/tafsir/{edition}/{n}.json`, with a `.complete` marker written last. Several books can be started; they download one at a time in a queue, and a queued book can be cancelled. Deleting asks for confirmation. The "Choose an edition" panel lists downloaded books right below "Recently used" (books already listed there are not repeated); the filter hides both sections. Every downloaded book carries a small "Downloaded" label wherever it is listed, so a recent book can be told apart by whether it works offline. A failure (server or storage) stops the queue and shows a message; the files already stored are kept and Resume continues from them. When an edition is complete, `fetchTafsirFor` reads the ayah from the local file (one parsed surah is cached) and never touches the network; otherwise it behaves as in the browser. A surah file that answers 404 is stored as an empty list, matching the per-ayah behaviour.

Surah files come in two shapes (a bare array, or an object with an `ayahs` array); `ayahTextFromSurahData` accepts both. Bridge methods used: `fileExists`, `fileWrite`, `fileDelete`, `fileSize`, `fileRead`, `downloadFile` (see `clients/android/app/src/main/java/xyz/naheel/quran/OfflineStore.java`).

## Touch scrolling inside the sheet

Long lists (edition picker, books page, index) used to ignore a share of quick swipes. Cause, found by bisecting with scripted touch swipes while the main thread was kept busy: `style.css` set `overscroll-behavior: contain` on every descendant of a panel (`.overlay-panel *`). With the rule on every element, list scrolling depended on the main thread; restricting it to the scrolling containers (`.menu-home`, `.sura-list`, `.edition-picker-list`, `.result-list`, `.aya-content`, `.panel-scroll`) removed the stalls (about 20 stalled swipes in 40 under load, against 3 or 4 that are boundary cases). Keep the rule on the scrollers only.

`sheet-gesture.js` also registers its `touchmove` listener as passive and never calls `preventDefault()`: the reader has `touch-action: none` and the lists contain their overscroll, so nothing needs cancelling. A drag decision needs 8 px of movement (14 px when the touch began on a scrolling list) and a clearly vertical direction. Verified in desktop Chrome with synthetic touches; not verified on a phone.
