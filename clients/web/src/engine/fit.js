// Makes every line of a page exactly as wide as the page, whatever the browser.
//
// The C printer (quran_printer.c) justifies in columns, one per character, which
// is no unit of width in a proportional font: a space, a tatweel and a beh are
// a tenth, a quarter and nearly a full em wide in me_quran, so lines of "71
// columns" came out anywhere between 19 and 30 em. Here the width is measured
// instead of predicted:
//
//   1. C gives the unjustified line, how wide it should be (a share of the
//      page, less than one for the short centered lines of the first and last
//      pages) and where tatweel may go (quran_line_plan).
//   2. The largest number of tatweel that fits within their share of the extra
//      width (layout.tatweelShare) is found by measuring candidate lines in a
//      hidden probe, at a fixed size so the result is in em and holds for any
//      font size. The tatweel are spread over the allowed spots the way
//      justify_line spreads them.
//   3. What is left over becomes an exact word spacing.
//   4. A line that is too wide even without any added tatweel is squeezed
//      horizontally, by at most layout.maxSqueeze.
//   5. verifyPage() re-checks the lines once they are in the document, at the
//      real font size, and squeezes any that still overflow (glyph advances
//      rounded to whole pixels on some platforms, a fallback font...).
//
// text-align-last: justify in style.css stays as the last step and only has
// the slack (layout.fitSlackEm plus rounding) to spread.

import { layout } from "./layout.js";

const TATWEEL     = "ـ";
const PROBE_PX    = 100;        // size lines are measured at; keep in sync with .fit-probe
// The aya number, which render.js draws as an inline-block. The probe stands in
// a box of the same width for it (.fit-marker; keep in sync with .aya-marker).
const MARKER_RE   = /\{\d+\}/;

// ---------- measuring ----------

let probe = null;

function getProbe() {
    if (!probe) {
        probe = document.createElement("div");
        probe.className = "fit-probe";
        probe.setAttribute("aria-hidden", "true");
        document.body.appendChild(probe);
    }
    return probe;
}

function fillProbeLine(el, text) {
    el.textContent = "";
    const parts = text.split(new RegExp(MARKER_RE.source, "g"));
    parts.forEach((part, i) => {
        if (part) el.appendChild(document.createTextNode(part));
        if (i < parts.length - 1) {
            const m = document.createElement("span");
            m.className = "fit-marker";
            el.appendChild(m);
        }
    });
}

// Widths, in em, of lines of text as the page would draw them. All lines are
// written first and read afterwards so the browser lays out once, not per line.
export function measureTexts(texts) {
    const p = getProbe();
    while (p.children.length < texts.length) p.appendChild(document.createElement("div"));
    const rows = Array.from(p.children);
    rows.forEach((row, i) => {
        if (i < texts.length) fillProbeLine(row, texts[i]);
        else row.textContent = "";
    });
    return texts.map((_, i) => rows[i].getBoundingClientRect().width / PROBE_PX);
}

// ---------- fitting ----------

// text with `count` tatweel spread evenly over the slots (the same split as
// justify_line: slot j gets floor((j+1)c/S) - floor(jc/S)), each inserted at
// the index the slot names.
export function stretch(text, count, slots) {
    if (!count || !slots.length) return text;
    const n = slots.length;
    let out = "", from = 0;
    for (let j = 0; j < n; ++j) {
        const extra = Math.floor((j + 1) * count / n) - Math.floor(j * count / n);
        if (!extra) continue;
        out += text.slice(from, slots[j]) + TATWEEL.repeat(extra);
        from = slots[j];
    }
    return out + text.slice(from);
}

function countSpaces(text) {
    let n = 0;
    for (const c of text) if (c === " ") ++n;
    return n;
}

const cache = new Map();

// Fits the body lines of one page. Returns one entry per line:
//   text    the line to draw, tatweel inserted
//   ws      word spacing to add, in em
//   center  true for a shrunk line that is centered rather than justified
//   squeeze horizontal scale, 1 unless the line is too wide even unstretched
//
// engine  from quran-engine.js (linePlan)
// lines   the unjustified lines of the page, header excluded, in order
// finish  turns a line into the text that is drawn (render.js rewrites some
//         letter sequences for the font), applied before every measurement
// measure replaceable for tests
export function fitPage(engine, page, lines, { simple, finish = s => s, measure = measureTexts }) {
    const cfg = layout;
    const key = [page, simple ? 1 : 0, cfg.pageTextEm, cfg.maxTatweelPerSlot,
                 cfg.tatweelShare, cfg.fitSlackEm, cfg.maxSqueeze].join("|");
    const hit = measure === measureTexts ? cache.get(key) : null;
    if (hit && hit.length === lines.length) return hit;

    const T = cfg.pageTextEm;
    const out = lines.map(text => ({ text: finish(text), ws: 0, center: false, squeeze: 1 }));

    // line 0 of the page text is the header, so body line j is line j + 1
    const items = [];
    lines.forEach((text, j) => {
        const plan = engine.linePlan(page, j + 1, text);
        if (!plan || !(plan.frac > 0)) return;
        items.push({
            j, text, slots: plan.slots, frac: plan.frac,
            target: plan.frac * T - cfg.fitSlackEm,
        });
    });
    if (!items.length) return out;

    const w0 = measure(items.map(it => finish(it.text)));
    items.forEach((it, i) => { it.w0 = it.w = w0[i]; it.lo = 0; it.hi = 0; });

    // Tatweel get a share of the extra width, as in justify_line (TATWEEL_RATIO
    // there); the rest is left to the gaps between words, or the words would
    // almost touch. Find the largest tatweel count within that share, for all
    // lines at once.
    for (const it of items) {
        it.budget = it.w0 + cfg.tatweelShare * (it.target - it.w0);
        if (it.slots.length && it.w0 <= it.budget) {
            it.hi = it.slots.length * cfg.maxTatweelPerSlot;
        }
    }
    for (;;) {
        const todo = items.filter(it => it.lo < it.hi);
        if (!todo.length) break;
        const mids = todo.map(it => (it.lo + it.hi + 1) >> 1);
        const widths = measure(todo.map((it, i) => finish(stretch(it.text, mids[i], it.slots))));
        todo.forEach((it, i) => {
            if (widths[i] <= it.budget) { it.lo = mids[i]; it.w = widths[i]; }
            else it.hi = mids[i] - 1;
        });
    }

    for (const it of items) {
        const stretched = stretch(it.text, it.lo, it.slots);
        const o = out[it.j];
        o.text   = finish(stretched);
        o.center = it.frac < 1;
        const spaces = countSpaces(stretched);
        if (spaces > 0 && it.w < it.target) o.ws = (it.target - it.w) / spaces;
        if (it.w0 > T) {
            // too wide even without any added tatweel
            o.squeeze = Math.max((T - cfg.fitSlackEm) / it.w0, 1 - cfg.maxSqueeze);
        }
        it.k = it.lo;
    }

    if (cfg.debug) logFit(page, items, out);
    if (measure === measureTexts) cache.set(key, out);
    return out;
}

function logFit(page, items, out) {
    const T = layout.pageTextEm;
    console.log(`[fit] page ${page + 1}: width ${T} em`);
    console.table(items.map(it => ({
        line:     it.j + 1,
        share:    it.frac,
        slots:    it.slots.length,
        tatweel:  it.k,
        natural:  +it.w0.toFixed(3),
        fitted:   +it.w.toFixed(3),
        wordGap:  +out[it.j].ws.toFixed(4),
        squeeze:  +out[it.j].squeeze.toFixed(4),
    })));
}

// ---------- checking the real thing ----------

// Run once the page is in the document, at its real font size, before
// verifyPage. fitPage works from widths measured at 100 px; the browser may
// draw the same text at a slightly different width at the real size (WebKit
// and Firefox can round glyph advances to whole pixels, and a few widths are
// not exactly linear in the font size). So each fitted line is measured again
// as it is really drawn, with justification off, and its word spacing is
// corrected by the difference. One pass is enough: word spacing is linear in
// the number of spaces. Reads first, writes after, so it forces two layouts.
export function calibratePage(pageEl) {
    const lines = [...pageEl.querySelectorAll(".ln[data-fit]:not(.ln-sq):not(.ln-c)")];
    if (!lines.length) return;
    const SPACE = /[\u00a0 ]/g;
    const rows = lines.map(ln => {
        const r = document.createRange();
        r.selectNodeContents(ln);
        return { ln, r, fs: parseFloat(getComputedStyle(ln).fontSize) };
    });
    for (const row of rows) row.ln.style.textAlignLast = "start";
    for (const row of rows) {
        row.w   = row.r.getBoundingClientRect().width;
        row.box = row.ln.clientWidth;
        row.n   = (row.ln.textContent.match(SPACE) || []).length;
    }
    for (const row of rows) row.ln.style.textAlignLast = "";
    const MIN_WS = -0.03; // em; tighter than this and words touch, squeeze instead
    const diffs = [];
    for (const { ln, fs, w, box, n } of rows) {
        if (n === 0 || box <= 0 || fs <= 0) continue;
        const delta = box - layout.fitSlackEm * fs - w; // px still to fill (or give back)
        diffs.push(delta / fs);
        if (Math.abs(delta) < 0.02 * fs) continue;
        const cur = parseFloat(ln.style.wordSpacing) || 0;
        ln.style.wordSpacing = Math.max(cur + delta / n / fs, MIN_WS).toFixed(4) + "em";
    }
    if (layout.debug && diffs.length) {
        const m = diffs.reduce((a, b) => a + Math.abs(b), 0) / diffs.length;
        console.log(`[fit] calibrate: ${diffs.length} lines, mean |error| ${m.toFixed(3)} em, `
            + `range ${Math.min(...diffs).toFixed(3)} to ${Math.max(...diffs).toFixed(3)} em, font ${rows[0].fs.toFixed(2)} px`);
    }
}

// Run once the page is in the document, at its real font size. Any line whose
// content is still wider than its box is squeezed to fit, however it got that
// way, and a squeeze that is no longer needed is taken off. Reads first,
// writes after, so it forces a single layout.
//
// This includes the lines fitPage already squeezed. Their squeeze was worked
// out from widths measured at 100 px, and a platform that draws the text a few
// per cent wider at the real size (glyph advances rounded to whole pixels, a
// different font build) leaves them wider than their box: the end of the line
// is cut off. calibratePage cannot help there, it only has word spacing to
// give, so these lines are measured again here, as drawn.
//
// The squeeze may go beyond layout.maxSqueeze, which limits what is planned
// from the measurements, up to layout.maxSqueezeHard: a line that is narrower
// than it should be reads better than one with its last words missing.
export function verifyPage(pageEl) {
    const checks = [];
    for (const ln of pageEl.querySelectorAll(".ln:not(.ln-c)")) {
        const range = document.createRange();
        range.selectNodeContents(ln);
        const cur = parseScaleX(ln.style.transform);
        // the width the line has before any transform: a squeezed line is
        // measured through its transform
        checks.push([ln, cur, ln.clientWidth, range.getBoundingClientRect().width / cur]);
    }
    for (const [ln, cur, box, content] of checks) {
        if (box <= 0) continue;
        const over = content > box * 1.002 + 0.5;
        const scale = over ? Math.max(box / content, 1 - layout.maxSqueezeHard) : 1;
        // the planned squeeze is kept while it still fits and is within a
        // per cent of what is needed (it leaves fitSlackEm, this does not)
        if (Math.abs(scale - cur) < 0.01 && content * cur <= box * 1.002 + 0.5) continue;
        if (scale >= 1) {
            ln.classList.remove("ln-sq");
            ln.style.transform = "";
        } else {
            ln.classList.add("ln-sq");
            ln.style.transform = `scaleX(${scale.toFixed(4)})`;
        }
        if (layout.debug) {
            console.log(`[fit] verify: line ${over ? "over by " + (content - box).toFixed(2) + " px" : "fits"}, `
                + `scale ${cur.toFixed(4)} -> ${scale.toFixed(4)}`);
        }
    }
}

function parseScaleX(transform) {
    const m = /scaleX\(([\d.]+)\)/.exec(transform || "");
    return m ? Number(m[1]) || 1 : 1;
}
