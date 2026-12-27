// Page geometry and line-fitting knobs, in one place.
//
// The page is typeset in em, not in columns: fit.js measures the real width of
// every line in the browser and makes it exactly `pageTextEm` wide, so the
// shape of a page does not depend on the browser, the font size or the screen.
// A narrower page means a larger font on a narrow phone, but the widest lines
// of the book no longer fit without a little horizontal squeeze; see maxSqueeze.
//
// Every value can be changed without rebuilding, to compare settings:
//
//   - in the address bar:  ?em=26.4&squeeze=0.05&hard=0.25&slack=0.1&tatweel=3&share=0.8&pad=1&narrow=0&fitdebug=1
//   - from the console (also on Android through chrome://inspect), which stores
//     the values and reloads:  quranLayout.set({ pageTextEm: 26.4 })
//     and  quranLayout.reset()  to go back to the defaults.
//
// Address bar values win over stored ones, stored ones over the defaults.

import { storage } from "../lib/native-bridge.js";

const DEFAULTS = {
    // Width of the text block of one page. Natural (unstretched) lines of the
    // book are at most about 26.3 em wide in me_quran, so with 26.4 or more no
    // line is ever squeezed; below that the few widest lines are. This goes
    // with the letter spacing of the font (fonts/rules/print.json): measure
    // again when that changes.
    pageTextEm: 25.3,

    // Largest horizontal squeeze applied to a line that is still too wide, as
    // a fraction (0.05 = 5%). A line needing more overflows by the rest.
    maxSqueeze: 0.05,

    // Largest squeeze verifyPage may apply to a line that is wider at its real
    // size than it was measured to be (see fit.js). Only lines that would
    // otherwise be cut off get this far; maxSqueeze still limits the squeeze
    // planned from the measurements.
    maxSqueezeHard: 0.25,

    // Room left unfilled by tatweel and the exact word spacing, in em. Small
    // differences between the measuring and the final rendering (glyph advances
    // rounded to whole pixels on some platforms) end up here instead of making
    // a line overflow. text-align-last: justify then closes the gap.
    fitSlackEm: 0.1,

    // Most tatweel stacked at one spot; justify_line in quran_printer.c uses 3.
    maxTatweelPerSlot: 3,

    // Share of the width a line needs beyond its natural width that is filled
    // with tatweel; the rest widens the gaps between words (TATWEEL_RATIO in
    // quran_printer.c). 1 would leave the gaps as narrow as a plain space,
    // 0.059 em, and words would nearly touch.
    tatweelShare: 0.8,

    // Padding around the text block of a page, in em (half on each side).
    pagePaddingEm: 1,

    // Log every fitted line to the console.
    debug: false,
};

// Applied on top of the defaults when the window is at most NARROW_MAX_PX wide
// (a phone held upright), where the font size is set by the page width: every
// em taken off the page is about 4% more font. The few widest lines of the
// book are squeezed a little more for it (about 0.5% of all lines at 23.9 em).
// Stored and address-bar values still win; ?narrow=0 switches this off.
// (The page border is dropped by a media query in style.css, not decided here:
// it follows the window as it is turned, and never applies to two pages.)
// Decided once, when the page loads.
const NARROW_MAX_PX = 600;
const NARROW = {
    pageTextEm:    23.9,
    pagePaddingEm: 0.4,
    maxSqueeze:    0.10,
};

const STORAGE_KEY = "quran-layout";

const LIMITS = {
    pageTextEm:        [15, 40],
    maxSqueeze:        [0, 0.3],
    maxSqueezeHard:    [0, 0.4],
    fitSlackEm:        [0, 1],
    maxTatweelPerSlot: [1, 12],
    tatweelShare:      [0, 1],
    pagePaddingEm:     [0, 2],
};

function clampValue(key, value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return DEFAULTS[key];
    const [lo, hi] = LIMITS[key];
    return Math.min(hi, Math.max(lo, n));
}

function sanitize(src) {
    const out = {};
    for (const key of Object.keys(LIMITS)) {
        if (src[key] !== undefined && src[key] !== null && src[key] !== "") {
            out[key] = clampValue(key, src[key]);
        }
    }
    if (src.debug !== undefined) out.debug = !!src.debug;
    return out;
}

function readStored() {
    try {
        return sanitize(JSON.parse(storage.getItem(STORAGE_KEY) || "{}"));
    } catch (_) {
        return {};
    }
}

function readQuery() {
    try {
        const q = new URLSearchParams(globalThis.location?.search || "");
        return sanitize({
            pageTextEm:        q.get("em"),
            maxSqueeze:        q.get("squeeze"),
            maxSqueezeHard:    q.get("hard"),
            fitSlackEm:        q.get("slack"),
            maxTatweelPerSlot: q.get("tatweel"),
            tatweelShare:      q.get("share"),
            pagePaddingEm:     q.get("pad"),
            debug:             q.has("fitdebug") ? q.get("fitdebug") !== "0" : undefined,
        });
    } catch (_) {
        return {};
    }
}

function isNarrow() {
    try {
        const off = new URLSearchParams(globalThis.location?.search || "").get("narrow") === "0";
        return !off && globalThis.innerWidth > 0 && globalThis.innerWidth <= NARROW_MAX_PX;
    } catch (_) {
        return false;
    }
}

const narrow = isNarrow();

export const layout = { ...DEFAULTS, ...(narrow ? NARROW : {}), ...readStored(), ...readQuery() };

// Width of one page box (text block plus padding), in em.
export function pageBoxEm() {
    return layout.pageTextEm + layout.pagePaddingEm;
}

// Hands the page width to style.css (#output is sized from it).
export function applyLayoutCss() {
    const root = document.documentElement.style;
    root.setProperty("--page-text-em", String(layout.pageTextEm));
    root.setProperty("--page-pad-em", String(layout.pagePaddingEm));
}

globalThis.quranLayout = {
    get: () => ({ ...layout }),
    set(values) {
        storage.setItem(STORAGE_KEY, JSON.stringify({ ...readStored(), ...sanitize(values) }));
        location.reload();
    },
    reset() {
        storage.setItem(STORAGE_KEY, "{}");
        location.reload();
    },
    defaults: { ...DEFAULTS },
};
