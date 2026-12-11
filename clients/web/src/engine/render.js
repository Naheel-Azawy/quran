import { parseHeaderLine, parseSuraLabel, toArabicDigits, digitsToArabic, escapeHtml, inlineSvg } from "../lib/text-utils.js";
import { suraTitles, suraAyaCount } from "./quran-index.js";
import { fitPage } from "./fit.js";

const LINES_PER_PAGE = 16;

// ---------------------------------------------------------------------------
// Native لا + hamza glyphs (me-quran font)
//
// The Tanzil text spells the hamza-in-the-middle case as
//     ل  [marks]  ـ  [marks]  U+0654  ا
// which no font can shape as one ligature. me-quran ships the glyphs for it
// (lam_hamza_arabicalef.zz20 / lamfinal_hamza_arabicalef.zz20) and its GSUB
// builds them from   ل  U+0621  ا   (marks in between are ignored by the
// lookup), so the text is rewritten to that form before it reaches the DOM.
//
// Enable/disable:
//   - set NATIVE_LAM_HAMZA_ALEF below, or
//   - call setNativeLamHamzaAlef(true|false) at runtime (re-render after), or
//   - open the page with ?lamhamza=0 (off) or ?lamhamza=1 (on).
//
// Only meaningful while the page font is me-quran: with any other font the
// U+0621 shows as a separate hamza letter, so switch it off for those.
// ---------------------------------------------------------------------------
const NATIVE_LAM_HAMZA_ALEF = true;

let nativeLamHamzaAlef = (() => {
    try {
        const q = new URLSearchParams(globalThis.location?.search || "").get("lamhamza");
        if (q === "0") return false;
        if (q === "1") return true;
    } catch (_) { /* no location (tests) */ }
    return NATIVE_LAM_HAMZA_ALEF;
})();

export function setNativeLamHamzaAlef(on) {
    nativeLamHamzaAlef = !!on;
}

export function isNativeLamHamzaAlef() {
    return nativeLamHamzaAlef;
}

const TASHKEEL = "\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED\u08D4-\u08FF";
const ALEFS    = "\u0627\u0623\u0625\u0622\u0671";
// ل, lam marks, tatweel, hamza marks / more tatweel, alef. The tatweel is
// required: it is what the source text puts in front of the combining hamza.
const LAM_TATWEEL_ALEF_RE = new RegExp(
    `\u0644([${TASHKEEL}\u0621]*)\u0640([${TASHKEEL}\u0621\u0640]*)([${ALEFS}])`, "g");
const DROP_RE = /[\u0640\u0621\u0654\u0655]/g; // tatweel and any hamza form

// full:   ل ْ ـ َ ٔ ا   ->   ل ْ ء َ ا    (lam marks, ء, hamza marks)
// simple: ل ـ ا         ->   ل ا          (simple text carries no hamza, but the
//                                          leftover tatweel would split the pair)
function fixLamHamzaAlef(text, simple) {
    return text.replace(LAM_TATWEEL_ALEF_RE, (_, lamMarks, hamzaMarks, alef) =>
        simple
            ? "\u0644" + alef
            : "\u0644" + lamMarks.replace(DROP_RE, "") + "\u0621" +
              hamzaMarks.replace(DROP_RE, "") + alef);
}

// These two decorative SVGs (the aya-end roundel and the sura-header
// banner) are art assets fetched once at startup, not part of icons.js's
// small UI-chrome icon set.
let ayaSvgTemplate  = "";
let suraSvgTemplate = "";

export async function loadRenderAssets() {
    ayaSvgTemplate = inlineSvg(await fetch("res/aya.svg").then(r => r.text()))
        .replace("<svg ", '<svg class="aya-marker-svg" ');
    suraSvgTemplate = inlineSvg(await fetch("res/header.svg").then(r => r.text()));
}

// Aya circle. Every rendered marker needs its own unique ids since
// several can be on screen (this page, its preloaded neighbours) at once
// and the template's <use xlink:href="#..."> references would otherwise
// collide.
let ayaMarkerSeq = 0;

function ayaMarkerSvg() {
    const uid = `aya${ayaMarkerSeq++}`;
    return ayaSvgTemplate
        .replace('<g id="header">',  `<g id="${uid}-header">`)
        .replace('<path id="repu"',  `<path id="${uid}-repu"`)
        .replace('xlink:href="#header"', `xlink:href="#${uid}-header"`)
        .replace('xlink:href="#repu"',   `xlink:href="#${uid}-repu"`);
}

// The same marker for text outside the page: a result, a title, a list row.
// Sized from the font size of the text around it (see .aya-marker-inline).
function ayaMarkerEl(num) {
    const el = document.createElement("span");
    el.className = "aya-marker aya-marker-inline";
    el.innerHTML = `${ayaMarkerSvg()}<span class="aya-marker-num">${toArabicDigits(num)}</span>`;
    return el;
}

// "sura name, marker with the aya number", as nodes to put in a label.
export function ayaRef(suraName, aya) {
    const f = document.createDocumentFragment();
    f.append(suraName, " ", ayaMarkerEl(aya + 1));
    return f;
}

// Sura header banner, same reasoning for the unique ids.
let suraHeaderSeq = 0;

function suraHeaderSvg(sura) {
    const uid = `sura${suraHeaderSeq++}`;
    return suraSvgTemplate
        .replace('id="sura-name"',   `id="${uid}-sura-name"`)
        .replace('id="sura-number"', `id="${uid}-sura-number"`)
        .replace('id="aya-count"',   `id="${uid}-aya-count"`)
        .replace("{{sura_name}}",   escapeHtml(suraTitles[sura] || ""))
        .replace("{{sura_number}}", toArabicDigits(sura + 1))
        .replace("{{aya_count}}",   toArabicDigits(suraAyaCount[sura] || 0));
}

// The engine writes "صفحة1" with no space; the Quran font's digits need one.
const headerNumber = text => digitsToArabic(text.replace(/([^\s\d])(?=\d)/g, "$1 "));

function mk_header(line) {
    const [suraText, pageText, juzuText] = parseHeaderLine(line);
    const { sura } = parseSuraLabel(suraText);
    const html =
          '<table class="header"><tr>' +
          `<td>${digitsToArabic(suraText)}</td>` +
          `<td>${headerNumber(pageText)}</td>` +
          `<td>${headerNumber(juzuText)}</td>` +
          '</tr></table>';
    return [html, sura];
}

// The sajda line. An aya that carries one has its words marked with private-use
// characters (SAJDA_OPEN / SAJDA_CLOSE) around the span, which render() turns
// into a styled span once the spaces have become &nbsp; (a tag with an attribute
// would not survive that). `span` is { first, last }, the words (from 0, the ۩
// token not being one) that carry the line; see quran_sajda_span in quran_core.h.
const SAJDA_OPEN  = "\uE000";
const SAJDA_CLOSE = "\uE001";

// text is the aya's text from the end of the previous aya up to and including
// its "{n}" marker; end is the offset of that marker. A line break may fall
// anywhere in the words, and a centered line's spaces are already &nbsp;.
function markSajda(text, end, span) {
    const words = [...text.slice(0, end).matchAll(/(?:(?!&nbsp;)\S)+/g)]
        .filter(m => m[0] !== "\u06E9");
    const first = words[span.first], last = words[span.last];
    if (!first || !last) return text;
    const b = last.index + last[0].length;
    return text.slice(0, first.index) + SAJDA_OPEN +
           text.slice(first.index, b) + SAJDA_CLOSE + text.slice(b);
}

function tag_ayas(input, sura, sajdaSpan) {
    const parts = [];
    let lastIndex = 0;

    const regex = /--\{([^}]+)\}--|\{(\d+)\}/g;
    let match;

    while ((match = regex.exec(input)) !== null) {
        const start = match.index;

        if (match[1]) {
            // Header match: --{ some header }--
            let segment = match[0];
            if (start > lastIndex) {
                const textBefore = input.slice(lastIndex, start);
                if (textBefore.trim()) {
                    segment = textBefore + segment;
                }
            }

            const nlIndex = input.indexOf("\n", regex.lastIndex) + 1;
            if (nlIndex > 0) {
                segment += input.slice(regex.lastIndex, nlIndex);
                regex.lastIndex = nlIndex;
            } else {
                // sura name is at the bottom of the page
                segment += input.slice(regex.lastIndex, input.length);
                regex.lastIndex = input.length;
            }
            segment = segment.replace("--{", "").replace("}--", "");
            sura = parseSuraLabel(match[1].replace(/&nbsp;/g, " ")).sura;
            // The band is absolutely positioned over the span, and the
            // sura name now lives inside it. The original line text is
            // kept (rendered transparent by .sura) purely as a spacer,
            // so the span still measures one full line exactly as before.
            parts.push(`<span class="sura" data-sura="${sura}">${suraHeaderSvg(sura)}${segment}</span>`);

        } else if (match[2]) {
            // Numbered marker: {1}, {2}, etc.
            const aya = match[2] - 1;
            if (aya == 0 && sura != 0 && sura != 8) {
                // shift bismillah
                const nlIndex = input.indexOf("\n", lastIndex) + 1;
                if (nlIndex > 0) {
                    parts.push(input.slice(lastIndex, nlIndex));
                    lastIndex = nlIndex;
                }
            }
            const nbspIndex = input.indexOf("\n", regex.lastIndex) + 1;
            if (nbspIndex > 0) {
                const rest = input.slice(regex.lastIndex, nbspIndex)
                      .replace(/&nbsp;/g, "").trim();
                if (!rest) {
                    regex.lastIndex = nbspIndex;
                }
            }
            const end = regex.lastIndex;
            let text = input.slice(lastIndex, end);
            const sajda = sajdaSpan && sajdaSpan(sura, aya);
            if (sajda) text = markSajda(text, start - lastIndex, sajda);
            const segment = text.replace(/ /g, "&nbsp;");
            parts.push(`<span class="aya" data-aya="${aya}" data-sura="${sura}">${segment}</span>`);
        }

        lastIndex = regex.lastIndex;
    }

    if (lastIndex < input.length) {
        const rest = input.slice(lastIndex);
        if (rest.trim()) {
            parts.push(rest);
        }
    }

    return parts.join('');
}

// tag_ayas wraps an aya (or a sura banner) in one span, and an aya usually runs
// over several lines. Every line is its own block (see .ln), so each must be
// well-formed on its own: a span still open at the end of a line is closed
// there and opened again, with the same attributes, at the start of the next.
// An aya is then several fragments sharing its data-sura and data-aya, which
// is how the page code finds all of them (see hoverAya in app.js, blinkAya,
// applyPlayingHighlight).
function balanceSpans(lines) {
    const open = [];
    return lines.map(l => {
        let out = open.join("") + l;
        for (const m of l.matchAll(/<span\b[^>]*>|<\/span>/g)) {
            if (m[0][1] === "/") open.pop();
            else open.push(m[0]);
        }
        out += "</span>".repeat(open.length);
        // a span reopened only to be closed at once: the end of a banner's line
        return out.replace(/<span\b[^>]*><\/span>/g, "");
    });
}

// WebKit (seen on iOS; reproduced in WebKitGTK) mis-justifies a line whose
// first and last items are plain text: with `text-align-last: justify` on
// #output it gives the slack to one end only. Centered lines (the first two
// and last four pages, and every basmala) slide sideways and ordinary lines
// come out ragged at the left edge. Blink always shares the slack evenly. An
// empty zero-width inline-block at both ends of each line makes the text an
// interior item, and WebKit then shares it evenly too. See .zw in style.css.
const LINE_EDGE = '<span class="zw"></span>';

// One line of the page. fit is what fitPage worked out for it (fit.js).
function lineHtml(inner, fit) {
    let cls = "ln", style = "";
    if (fit.center)      cls += " ln-c";
    if (fit.squeeze < 1) {
        cls += " ln-sq";
        style += `transform:scaleX(${fit.squeeze.toFixed(4)});`;
    }
    if (fit.ws > 0) style += `word-spacing:${fit.ws.toFixed(4)}em;`;
    // lines fitPage justified by measurement; calibratePage corrects these
    const tag = fit.text && fit.text[0] !== " " ? " data-fit" : "";
    return `<span class="${cls}"${tag}${style ? ` style="${style}"` : ""}>${LINE_EDGE}${inner}${LINE_EDGE}</span>`;
}

const EMPTY_LINE = '<span class="ln"><br></span>';

export function render(engine, page, simple) {
    // not justified in columns: fitPage justifies by measuring, see fit.js
    const lines = engine.get_page(page, simple, false).split("\n");
    const [header, headerSura] = mk_header(lines[0]);
    // The ayas before the first banner on the page belong to the sura of the
    // page's first aya. The header names the sura holding most of the page
    // (see quran-index.js), which is a later one when a sura ends at the top.
    const first = engine.pageFirstAya(page);
    const sura  = first ? first.sura : headerSura;

    // TODO: pages 0-1 render extra lines that don't belong on the page;
    // cut them off here until that's fixed upstream
    const raw = lines.slice(1, page <= 1 ? 9 : LINES_PER_PAGE);

    // Rewrite before anything below tags the text; the aya and sura regexes in
    // tag_ayas never look at these characters. fitPage measures the rewritten
    // text, as that is what the font draws.
    const finish = s => nativeLamHamzaAlef ? fixLamHamzaAlef(s, simple) : s;
    const fits   = fitPage(engine, page, raw, { simple, finish });

    // non-breaking spaces if the line is centered (starts with a space)
    let body = fits.map(f => f.text[0] == ' ' ? f.text.replace(/ /g, "&nbsp;") : f.text);
    const tagged = tag_ayas(body.join("\n"), sura, engine.sajdaSpan)
          .replace(/\uE000/g, '<span class="sajda">')
          .replace(/\uE001/g, "</span>");
    body = balanceSpans(tagged.split("\n"));
    if (body.length !== fits.length) {
        console.warn(`render: ${body.length} lines tagged for ${fits.length} fitted`);
    }

    body = body.map((l, i) => lineHtml(l, fits[i] || { ws: 0, squeeze: 1, center: false })).join("");
    body = body.replace(/\{(\d+)\}/g, (_, num) =>
        `<span class="aya-marker">${ayaMarkerSvg()}<span class="aya-marker-num">${toArabicDigits(num)}</span></span>`);

    if (fits.length < LINES_PER_PAGE) {
        body += EMPTY_LINE.repeat(LINES_PER_PAGE - fits.length);
    }

    const div = document.createElement("div");
    div.className = "page";
    div.innerHTML = `${header}<div class="page-text">${body}</div>`;
    return div;
}
