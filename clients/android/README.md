# Android client

A minimal WebView wrapper around the web UI (`clients/web`) -- no Gradle,
no Kotlin, no AndroidX/support libraries. Just:

* `MainActivity` -- a full-screen `WebView` loading
  `file:///android_asset/index.html` (the same `build/web/*` the browser
  version ships), with one `JavascriptInterface` object added as
  `Android`.
* `AndroidBridge` -- everything that object exposes: SharedPreferences
  storage, real Android HTTP requests (for the tafsir mirrors), and
  control of a native audio player. See
  `clients/web/src/lib/native-bridge.js` for the JS side of this contract.
* `PlaybackManager` -- two `android.media.MediaPlayer`s, mirroring the
  two crossfading "slots" `audio.js` already used as `<audio>` elements
  (see `clients/web/src/app/audio-slot.js`). All playback *decisions*
  (what to play, when to crossfade, auto-advance...) still live in
  `audio.js`; this class only carries them out.
* `PlaybackService` -- a foreground service that owns *only* the
  notification / lock-screen transport surface (via
  `Notification.MediaStyle` + a plain `android.media.session.MediaSession`,
  both framework APIs, no support-lib `MediaSessionCompat` needed since
  minSdk is 21). Button taps are broadcast back to `MainActivity`, which
  relays them into `audio.js` as if the in-page buttons were pressed.

## Building

This is built straight from `android.mk` in this directory, which the top-level `Makefile` includes (`make android`),
using only the command-line Android SDK tools -- `aapt2`, `d8`,
`zipalign`, `apksigner` -- and a plain `javac`/`keytool`. No Gradle
wrapper, no Android Studio project files. See the `# ANDROID` section of
`android.mk` for the exact steps and the environment variables it reads
(`ANDROID_SDK_ROOT`, `KEYSTORE`, etc).

You'll need the SDK's command-line tools and at least one platform +
build-tools version installed, e.g. via `sdkmanager`:

```
sdkmanager "platform-tools" "platforms;android-34" "build-tools;34.0.0"
```

## Signing

`make android` signs the APK so it installs on a device without any
extra setup: if you don't set `KEYSTORE`/`KEYSTORE_PASS`/`KEY_ALIAS`/
`KEY_PASS`, the Makefile generates and reuses a throwaway
`build/android/debug.keystore` (password `android`) the first time it's
needed. Pass your own to sign for release, e.g.:

```
make android KEYSTORE=/path/to/release.keystore KEYSTORE_PASS=... \
             KEY_ALIAS=... KEY_PASS=...
```

## What's intentionally left out

* Round icons, and per-density launcher bitmaps by default. The launcher
  icon is built from the web app's SVG (`ICON_SVG` in `android.mk`) as
  vector XML: an `<adaptive-icon>` on API 26+ and one flat vector with the
  background baked in on API 21-25. Set `ANDROID_PNG_ICONS=1` to render flat
  PNGs per density instead (the adaptive icon is then dropped).
* Offline audio exists only for mp3quran whole-sura files (see "Offline audio" below); per-ayah everyayah audio still
  stream on demand, exactly like the browser version.
* Handling the case where the Activity is destroyed (app swiped away)
  while a foreground playback notification is still up: notification
  buttons rely on a receiver registered by `MainActivity`, so once that's
  gone, taps stop reaching `audio.js` until the app is reopened. Fine for
  a "lite" wrapper; worth revisiting (e.g. move the receiver into a
  long-lived `Application` subclass) if that turns out to matter in
  practice.

## Layout

    app/src/main/AndroidManifest.xml, java/ (the four classes), res/
    scripts/    icon converters used by android.mk (svg-to-vector.js, gen-legacy-icon.js)
    android.mk  the whole build, no Gradle

## Offline audio

`OfflineStore.downloadBinary` stores a sura file under `offline/audio/` the same way (`.part` then rename), without inspecting the content; it requires the byte count to match when the API gave one and the SHA-256 when given (status -3 on mismatch). `filePath(rel)` returns the absolute path, which the web layer passes to `audioSetSrc`; `MediaPlayer.setDataSource` accepts it. `PlaybackManager.seek` before the player is prepared is now kept and applied on prepare, since sura playback sets the source and then seeks to the ayah. Same status: compiled and exercised on a desktop JVM only.

## Offline tafsir files

`OfflineStore` keeps downloaded tafsir books under `filesDir/offline/`. Every path arrives from JavaScript, so each is resolved and rejected unless it stays inside that directory. A download goes to `<name>.part` and is renamed only after a complete response whose first non-blank byte is `[` or `{`, so a file that exists is whole and an HTML error page is never kept. Reads and downloads run on the `network` executor and report through `window.__nativeFileResolve`. The Java layer has been compiled and exercised on a desktop JVM only; it has not run on a device.
