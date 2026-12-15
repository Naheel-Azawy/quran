# Icons

`ic_base.svg` is the only icon source. Every other icon is generated from it
when the project is built:

- web: `icon.png`, `icon_*x*.png` and `manifest.webmanifest` in `build/web`
  (`clients/web/webpack.config.js`, ImageMagick; rendered again when the SVG is
  newer than the PNG),
- Android: the adaptive-icon foreground and the legacy icon
  (`clients/android/android.mk`, `clients/android/scripts/`).

Nothing in this folder except `ic_base.svg` is used by a build. The other files
are kept for later:

- `ic_base.paper.svg`: paper-yellow theme version.
- `ic_base.white.svg`: white theme version.
- `ic_base.previous.svg`: the icon used before the star was added.

To switch, copy one over `ic_base.svg`, then set the launcher background colour
to the colour of its first `<rect fill=...>` in
`clients/android/app/src/main/res/values/colors.xml` and in `ICON_BG` /
`ICON_BG_HEX` in `clients/android/android.mk`, and `background_color` in
`clients/web/webpack.config.js`.

Design notes: the art stays inside the central 72/108 of the canvas (the part an
Android launcher always shows); the star edge is cut away around the letters and
marks so they do not overlap it; the paths use no masks or clip paths because the
Android vector conversion cannot represent them.
