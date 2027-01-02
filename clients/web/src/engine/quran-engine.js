import { loadWasm, decodeWchar32 } from "./wasm-loader.js";

const SIZEOF_WCHAR_T     = 4;
const MATCH_FIELDS       = 3; // quran_match_t: loc, start, end
const MATCH_SIZE         = MATCH_FIELDS * 2;

// quran_index_entry_t in quran_core.h: four uint16 (kind, number, page, loc)
const INDEX_ENTRY_FIELDS = 4;
const INDEX_ENTRY_SIZE   = INDEX_ENTRY_FIELDS * 2;
const INDEX_KIND_SURA    = 0; // QURAN_INDEX_SURA
const SURA_NAME_MAX      = 64; // wchar_t slots, longest real name is 9, title about 30

// Everything the C side must export for this file to work.
const REQUIRED_EXPORTS = [
    "memory", "malloc", "free", "quran_printer_init",
    "swprint_page", "quran_read", "quran_read_wchar", "quran_search_matches",
    "quran_index", "quran_sura_ayas", "quran_sura_name", "quran_sura_title",
    "quran_aya_page", "quran_page_first_loc", "quran_page_header_sura", "quran_line_plan",
    "quran_sajda_span",
];

// Scratch block for quran_line_plan, allocated once: the share (one float),
// the slot indices (int32), then the line (wchar_t). A line has at most about
// 120 characters; longer ones are not planned.
const PLAN_MAX_SLOTS = 128;
const PLAN_MAX_CHARS = 255;
const PLAN_FRAC_OFF  = 0;
const PLAN_SLOTS_OFF = 4;
const PLAN_TEXT_OFF  = PLAN_SLOTS_OFF + PLAN_MAX_SLOTS * 4;
const PLAN_BYTES     = PLAN_TEXT_OFF + (PLAN_MAX_CHARS + 1) * SIZEOF_WCHAR_T;

// Loads quran.wasm and returns a small object exposing the handful of
// operations the rest of the app needs (page text, single-ayah text,
// and full-text search), without leaking any of the raw malloc/free
// pointer bookkeeping to callers.
export async function loadQuranEngine(wasmPath = "quran.wasm") {
    const exports = await loadWasm(wasmPath);
    const missing = REQUIRED_EXPORTS.filter(name => !(name in exports));
    if (missing.length) {
        // an old quran.wasm built before the index API existed
        throw new Error(`${wasmPath} does not export: ${missing.join(", ")}. Rebuild it.`);
    }
    const {
        memory, malloc, free,
        quran_printer_init,
        swprint_page, quran_read, quran_read_wchar, quran_search_matches,
        quran_index, quran_sura_ayas, quran_sura_name, quran_sura_title,
        quran_aya_page, quran_page_first_loc, quran_page_header_sura, quran_line_plan,
        quran_sajda_span,
    } = exports;

    quran_printer_init();

    function get_page(page, simple = false, just = true) {
        const ptr = malloc(2048 * SIZEOF_WCHAR_T);
        swprint_page(ptr, page, simple, just);
        const str = decodeWchar32(memory, ptr);
        free(ptr);
        return str;
    }

    function get_aya(sura, aya, simple = false) {
        sura = Number(sura), aya = Number(aya);
        const len = quran_read(sura, aya, null);
        const ptr = malloc(SIZEOF_WCHAR_T * (len + 1));
        const len_real = quran_read_wchar(sura, aya, ptr, len, simple);
        // quran_read_wchar does not null-terminate. decodeWchar32 scans
        // for a terminator to know where to stop, so without one it
        // reads into whatever heap garbage follows -- occasionally a
        // value outside the Unicode range, which throws. The +1 slot in
        // the malloc above exists for exactly this; write it.
        new Uint32Array(memory.buffer, ptr, len + 1)[len_real] = 0;
        const str = decodeWchar32(memory, ptr).slice(0, len_real) + ` {${aya + 1}}`;
        free(ptr);
        return str;
    }

    // get_aya's trailing "{N}" marker is meant for tag_ayas' page markup,
    // not for display; strip it wherever the aya text is shown directly.
    function ayaText(sura, aya, simple) {
        return get_aya(sura, aya, simple).replace(/\s*\{\d+\}\s*$/, "");
    }

    function locDecode(loc) {
        // matches QURAN_LOC(sura, aya) = (sura << 9) | aya
        return { sura: loc >> 9, aya: loc & 0x1FF };
    }

    // Finds target, in either spelling and with or without marks (the rules are
    // in quran_search.c). Returns the ayas that match, in order:
    // [{ sura, aya, spans: [[start, end], ...] }], the spans being indices in
    // ayaText(sura, aya, false).
    function search(target, simple = true) {
        const target_w = [...target.normalize("NFKC")].map(c => c.codePointAt(0)); // ﷲ, ﻻ and the like
        target_w.push(0);
        const target_ptr = malloc(target_w.length * SIZEOF_WCHAR_T);
        new Uint32Array(memory.buffer).set(target_w, target_ptr / 4);

        // first run to get the match count, second to fill the buffer
        const count = quran_search_matches(null, 0, target_ptr, simple);
        const ayas  = [];
        if (count > 0) {
            const ptr = malloc(count * MATCH_SIZE);
            quran_search_matches(ptr, count, target_ptr, simple);
            const raw = new Uint16Array(memory.buffer, ptr, count * MATCH_FIELDS);
            let last = -1;
            for (let i = 0; i < raw.length; i += MATCH_FIELDS) {
                if (raw[i] !== last) ayas.push({ ...locDecode(raw[i]), spans: [] });
                last = raw[i];
                ayas[ayas.length - 1].spans.push([raw[i + 1], raw[i + 2]]);
            }
            free(ptr);
        }
        free(target_ptr);
        return ayas;
    }

    // Spans of search(), as indices in ayaText(sura, aya, true): that text has the
    // same letters without the marks.
    function simpleSpans(sura, aya, spans) {
        const full = ayaText(sura, aya, false), bare = ayaText(sura, aya, true);
        const before = [0]; // before[i]: letters of bare that come before index i of full
        let n = 0;
        for (const c of full) {
            if (n < bare.length && (/[أإٱ]/.test(c) ? "ا" : c) === bare[n]) ++n;
            before.push(n);
        }
        return spans.map(([start, end]) => [before[start], before[end]]).filter(([start, end]) => end > start);
    }

    // ---------- index (see quran_core.h) ----------

    // Suras and juzus in page order: [{ kind: "sura" | "juzu", number,
    // page, loc }], all numbers zero-based.
    function getIndex() {
        const count = quran_index(0, 0);
        const ptr = malloc(count * INDEX_ENTRY_SIZE);
        const written = Math.min(quran_index(ptr, count), count);
        // the view is made after malloc, which could have grown the memory
        const raw = new Uint16Array(memory.buffer, ptr, written * INDEX_ENTRY_FIELDS);
        const entries = [];
        for (let i = 0; i < written; ++i) {
            const [kind, number, page, loc] = raw.subarray(i * INDEX_ENTRY_FIELDS,
                                                           (i + 1) * INDEX_ENTRY_FIELDS);
            entries.push({
                kind: kind === INDEX_KIND_SURA ? "sura" : "juzu",
                number, page, loc,
            });
        }
        free(ptr);
        return entries;
    }

    function suraName(sura) {
        const ptr = malloc(SURA_NAME_MAX * SIZEOF_WCHAR_T);
        const len = quran_sura_name(sura, ptr, SURA_NAME_MAX); // terminates the string
        const str = len ? decodeWchar32(memory, ptr) : "";
        free(ptr);
        return str;
    }

    // "sura" and the name with vowel marks, for headers.
    function suraTitle(sura) {
        const ptr = malloc(SURA_NAME_MAX * SIZEOF_WCHAR_T);
        const len = quran_sura_title(sura, ptr, SURA_NAME_MAX);
        const str = len ? decodeWchar32(memory, ptr) : "";
        free(ptr);
        return str;
    }

    // How to justify one line of an unjustified page (get_page(page, simple,
    // false)): { frac, slots } where frac is the share of the page width the
    // line should fill (0: leave it alone) and slots the indices of the text
    // where tatweel may be inserted. line is the index in the page text, the
    // header being 0. null for a line too long to plan.
    let planPtr = 0;

    function linePlan(page, line, text) {
        const chars = Array.from(text, c => c.codePointAt(0));
        if (chars.length > PLAN_MAX_CHARS) return null;
        if (!planPtr) {
            planPtr = malloc(PLAN_BYTES);
            if (!planPtr) return null;
        }
        // views are made after the malloc above, which could have grown the memory
        const textPtr = planPtr + PLAN_TEXT_OFF;
        const txt = new Uint32Array(memory.buffer, textPtr, PLAN_MAX_CHARS + 1);
        txt.set(chars);
        txt[chars.length] = 0;

        const n = quran_line_plan(page, line, textPtr,
                                  planPtr + PLAN_FRAC_OFF, planPtr + PLAN_SLOTS_OFF,
                                  PLAN_MAX_SLOTS);
        const frac  = new Float32Array(memory.buffer, planPtr + PLAN_FRAC_OFF, 1)[0];
        const slots = Array.from(new Int32Array(memory.buffer, planPtr + PLAN_SLOTS_OFF, n));
        return { frac, slots };
    }

    // Words that carry the sajda line (see quran_sajda_span in quran_core.h):
    // { first, last }, zero-based and inclusive, or null for an aya without one.
    let sajdaPtr = 0;

    function sajdaSpan(sura, aya) {
        if (!sajdaPtr) {
            sajdaPtr = malloc(8);
            if (!sajdaPtr) return null;
        }
        if (!quran_sajda_span(sura, aya, sajdaPtr, sajdaPtr + 4)) return null;
        const [first, last] = new Int32Array(memory.buffer, sajdaPtr, 2);
        return { first, last };
    }

    const suraAyas     = sura => quran_sura_ayas(sura);
    const ayaPage      = (sura, aya) => quran_aya_page(sura, aya);      // -1 if invalid
    // { sura, aya } of the first aya on a page, null if invalid
    const pageFirstAya = page => {
        const loc = quran_page_first_loc(page);
        return loc < 0 ? null : locDecode(loc);
    };
    const pageHeaderSura = page => quran_page_header_sura(page);        // sura the page header names, -1 if invalid

    return {
        get_page, get_aya, ayaText, search, simpleSpans, linePlan, sajdaSpan,
        getIndex, suraName, suraTitle, suraAyas, ayaPage, pageFirstAya, pageHeaderSura,
    };
}
