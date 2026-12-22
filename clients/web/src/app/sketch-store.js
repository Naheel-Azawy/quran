// Handwriting on the pages: what is kept, and how little space it takes.
//
// A page's strokes live under one key of their own, "quran-sketch-<page>", and
// a small index ("quran-sketch-index": page -> size and time) lists the pages
// that have any, so the notes list never has to read them all. Storage is the
// interface of native-bridge.js: SharedPreferences on Android (one XML file
// that is rewritten whole on every change), localStorage in a browser (about
// 5 million characters for the whole origin). Both are the reason for the
// care taken here:
//
//   - A stroke is a few dozen points, not one per pointer event: the path is
//     simplified (Ramer-Douglas-Peucker) to a deviation far below what the eye
//     sees, on a 4096 x 4096 grid over the page, then written as deltas in a
//     base-64 variable-length code, about two characters per point.
//   - A page is held to PAGE_MAX characters and all sketches together to
//     TOTAL_MAX, about a third of what a browser offers, which leaves the
//     reader's other settings, bookmarks and the tafsir cache room. A stroke
//     that would go over a limit is refused, and the caller says so.
//   - A write the browser itself refuses (quota) is caught and reported the
//     same way, and leaves what was stored before as it was.
//
// A stroke in memory: { tool: "pen" | "marker", color: 0..N-1, pts: [x0, y0, x1, y1, ...] }
// with integers on the grid. Colour is an index into PALETTE in sketch.js.

import { storage } from "../lib/native-bridge.js";

export const GRID = 4096;                // points per page side
export const PAGE_MAX  = 60000;          // characters kept for one page
export const TOTAL_MAX = 1500000;        // characters kept for all pages
export const STROKE_MAX_POINTS = 4000;   // before simplification

const INDEX_KEY = "quran-sketch-index";
const pageKey = page => `quran-sketch-${page}`;
const VERSION = "1";

const TOOL_CHAR = { pen: "p", marker: "h" };
const CHAR_TOOL = { p: "pen", h: "marker" };

// 64 characters, none of which is "." (the stroke separator) or ":" (the version)
const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const DIGIT = Object.fromEntries([...ALPHA].map((c, i) => [c, i]));

// ---------- codec ----------

// Unsigned varint, 5 bits per character; bit 5 says "more follows".
function putUint(out, n) {
    while (n >= 32) {
        out.push(ALPHA[32 | (n & 31)]);
        n >>>= 5;
    }
    out.push(ALPHA[n]);
}

const zigzag = n => (n << 1) ^ (n >> 31);
const unzigzag = n => (n >>> 1) ^ -(n & 1);

export function encodeStroke(s) {
    const out = [TOOL_CHAR[s.tool] || "p", String(s.color % 10)];
    let px = 0, py = 0;
    for (let i = 0; i < s.pts.length; i += 2) {
        const x = s.pts[i], y = s.pts[i + 1];
        putUint(out, zigzag(x - px));
        putUint(out, zigzag(y - py));
        px = x; py = y;
    }
    return out.join("");
}

export function decodeStroke(str) {
    if (str.length < 2) return null;
    const tool = CHAR_TOOL[str[0]];
    const color = Number(str[1]);
    if (!tool || !Number.isInteger(color)) return null;
    const pts = [];
    let px = 0, py = 0, i = 2;
    const getUint = () => {
        let n = 0, shift = 0;
        for (;;) {
            if (i >= str.length) return null;
            const d = DIGIT[str[i++]];
            if (d === undefined) return null;
            n += (d & 31) * 2 ** shift;      // not <<: a long run must not wrap
            if (!(d & 32)) return n;
            shift += 5;
            if (shift > 30) return null;
        }
    };
    while (i < str.length) {
        const dx = getUint(), dy = getUint();
        if (dx === null || dy === null) return null;
        px += unzigzag(dx); py += unzigzag(dy);
        if (px < 0 || py < 0 || px >= GRID || py >= GRID) return null;
        pts.push(px, py);
    }
    return pts.length >= 2 ? { tool, color, pts } : null;
}

export function encodePage(strokes) {
    return VERSION + ":" + strokes.map(encodeStroke).join(".");
}

export function decodePage(str) {
    if (!str || typeof str !== "string" || !str.startsWith(VERSION + ":")) return [];
    const out = [];
    for (const part of str.slice(2).split(".")) {
        const s = decodeStroke(part);
        if (s) out.push(s);
    }
    return out;
}

// Ramer-Douglas-Peucker on a flat [x, y, ...] list; eps in grid units.
export function simplify(pts, eps) {
    const n = pts.length / 2;
    if (n <= 2) return pts.slice();
    const keep = new Uint8Array(n);
    keep[0] = keep[n - 1] = 1;
    const stack = [[0, n - 1]];
    const eps2 = eps * eps;
    while (stack.length) {
        const [a, b] = stack.pop();
        const ax = pts[2 * a], ay = pts[2 * a + 1], bx = pts[2 * b], by = pts[2 * b + 1];
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        let far = -1, farD = eps2;
        for (let i = a + 1; i < b; i++) {
            const x = pts[2 * i], y = pts[2 * i + 1];
            let d2;
            if (len2 === 0) {
                d2 = (x - ax) ** 2 + (y - ay) ** 2;
            } else {
                const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
                d2 = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
            }
            if (d2 > farD) { farD = d2; far = i; }
        }
        if (far >= 0) {
            keep[far] = 1;
            stack.push([a, far], [far, b]);
        }
    }
    const out = [];
    for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[2 * i], pts[2 * i + 1]);
    return out;
}

// ---------- the index ----------

let indexCache = null;

function readIndex() {
    if (indexCache) return indexCache;
    let idx = {};
    try {
        const v = JSON.parse(storage.getItem(INDEX_KEY) || "{}");
        if (v && typeof v === "object" && !Array.isArray(v)) idx = v;
    } catch (_) { /* damaged: rebuilt below, entry by entry, as pages are saved */ }
    for (const k of Object.keys(idx)) {
        const e = idx[k];
        if (!Number.isInteger(Number(k)) || !Number.isFinite(e?.n) || !Number.isFinite(e?.t)) delete idx[k];
    }
    return (indexCache = idx);
}

function writeIndex(idx) {
    storage.setItem(INDEX_KEY, JSON.stringify(idx));
    indexCache = idx;
}

// [{ page, size, time }], newest first
export function sketchPages() {
    return Object.entries(readIndex())
        .map(([p, e]) => ({ page: Number(p), size: e.n, time: e.t }))
        .sort((a, b) => b.time - a.time);
}

export function hasSketch(page) {
    return !!readIndex()[page];
}

export function usedChars() {
    return Object.values(readIndex()).reduce((a, e) => a + e.n, 0);
}

// ---------- pages ----------

const pageCache = new Map();   // page -> strokes (what the canvases draw)

export function loadStrokes(page) {
    let strokes = pageCache.get(page);
    if (!strokes) {
        let raw;
        try { raw = storage.getItem(pageKey(page)); } catch (_) { raw = undefined; }
        strokes = decodePage(raw);
        pageCache.set(page, strokes);
    }
    return strokes;
}

// Stores `strokes` as the page's sketch (an empty list removes it).
// Returns { ok: true } or { ok: false, reason: "page" | "total" | "storage" }.
// Nothing changes when it is not ok.
export function saveStrokes(page, strokes) {
    const idx = readIndex();
    if (!strokes.length) {
        deleteSketch(page);
        return { ok: true };
    }
    const text = encodePage(strokes);
    if (text.length > PAGE_MAX) return { ok: false, reason: "page" };
    const others = usedChars() - (idx[page]?.n || 0);
    if (others + text.length > TOTAL_MAX) return { ok: false, reason: "total" };
    try {
        storage.setItem(pageKey(page), text);
        writeIndex({ ...idx, [page]: { n: text.length, t: Date.now() } });
    } catch (_) {
        return { ok: false, reason: "storage" };
    }
    pageCache.set(page, strokes);
    return { ok: true };
}

export function deleteSketch(page) {
    const idx = { ...readIndex() };
    delete idx[page];
    try {
        storage.removeItem(pageKey(page));
        writeIndex(idx);
    } catch (_) { /* nothing worth more than the next attempt */ }
    pageCache.delete(page);
}
