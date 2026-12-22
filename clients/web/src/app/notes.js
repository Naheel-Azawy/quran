// Notes: what the reader keeps of the text, in one list.
//
//   - an aya marked as noted: highlighted on its page, with an optional note
//     typed by the reader. Stored as [{ sura, aya, note?, t }] (newest first)
//     under one key of the storage interface from native-bridge.js
//     (SharedPreferences on Android, localStorage in a browser). The key is
//     still "quran-bookmarks", so what an older build saved is found.
//   - a page with handwriting (sketch.js). Its strokes are stored per page by
//     sketch-store.js; this list only reads the index and a thumbnail of it.
//
// Both kinds are listed together, newest first, and either can be opened (the
// reader goes to the aya or the page) or deleted from the list.

import { injectIcons } from "./icons.js";
import { ayaRef } from "../engine/render.js";
import { storage } from "../lib/native-bridge.js";
import { t, localizeNumber } from "./strings.js";
import { suraNames, suraOfPage, pageOfSuraAya } from "../engine/quran-index.js";
import { closeAllPanels } from "./panels.js";
import { blinkAya } from "./navigation.js";
import { sketchPages, loadStrokes, deleteSketch, usedChars, TOTAL_MAX } from "./sketch-store.js";
import { paintThumb, repaint as repaintSketches } from "./sketch.js";

const KEY = "quran-bookmarks";
export const NOTE_MAX_CHARS = 1000;
const LEGACY_T = 1.6e12;   // notes saved before they had a time sort below every new one, in their order

let vp = null;
let engine = null;
let openAya = () => {};
export function setViewPager(pager) { vp = pager; }
export function setEngine(e) { engine = e; }
export function setOpenAya(fn) { openAya = fn; }

function load() {
    try {
        const list = JSON.parse(storage.getItem(KEY) || "[]");
        if (!Array.isArray(list)) return [];
        return list
            .filter(b => Number.isInteger(b?.sura) && Number.isInteger(b?.aya))
            .map((b, i) => ({
                sura: b.sura, aya: b.aya,
                note: typeof b.note === "string" ? b.note : "",
                t: Number.isFinite(b.t) ? b.t : LEGACY_T - i,
            }));
    } catch (e) {
        return [];
    }
}

function save(list) {
    storage.setItem(KEY, JSON.stringify(list.map(b => {
        const o = { sura: b.sura, aya: b.aya, t: b.t };
        if (b.note) o.note = b.note;
        return o;
    })));
}

const same = (b, sura, aya) => b.sura === sura && b.aya === aya;

export function isNoted(sura, aya) {
    return load().some(b => same(b, sura, aya));
}

export function getNote(sura, aya) {
    return load().find(b => same(b, sura, aya))?.note || "";
}

// Adds the aya to the notes if it is not there, removes it (with its text)
// otherwise. Returns whether it is noted afterwards.
export function toggleNote(sura, aya) {
    const list = load();
    const i = list.findIndex(b => same(b, sura, aya));
    if (i >= 0) list.splice(i, 1);
    else list.unshift({ sura, aya, note: "", t: Date.now() });
    save(list);
    afterChange();
    return i < 0;
}

// Sets the text of an aya that is noted (does nothing for any other).
export function setNote(sura, aya, text) {
    const list = load();
    const b = list.find(x => same(x, sura, aya));
    if (!b) return;
    b.note = text.slice(0, NOTE_MAX_CHARS);
    save(list);
    renderNotesList();
}

function removeNote(sura, aya) {
    save(load().filter(b => !same(b, sura, aya)));
    afterChange();
}

function afterChange() {
    applyMarks();
    renderNotesList();
}

// Marks the noted ayas on the page(s) in `root`: every line fragment of the aya.
export function applyMarks(root = document.getElementById("output")) {
    if (!root) return;
    const noted = new Set(load().map(b => `${b.sura}:${b.aya}`));
    for (const el of root.querySelectorAll(".aya")) {
        el.classList.toggle("noted", noted.has(`${el.dataset.sura}:${el.dataset.aya}`));
    }
}

// Mirrors the state onto the aya sheet: the Note button and the text field.
export function syncNoteButton(shown) {
    const btn = document.getElementById("btn-aya-note");
    const wrap = document.getElementById("aya-note-wrap");
    if (!btn || !shown) return;
    const on = isNoted(shown.sura, shown.aya);
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
    wrap.hidden = !on;
    const field = document.getElementById("aya-note");
    if (document.activeElement !== field) field.value = on ? getNote(shown.sura, shown.aya) : "";
}

// The text field of the aya sheet. Saved a moment after typing stops, and
// whenever the field loses focus or another aya is shown.
export function bindNoteField(getShown, onShownChanged) {
    const field = document.getElementById("aya-note");
    let timer = null, pending = null;
    const flush = () => {
        clearTimeout(timer);
        timer = null;
        if (pending) { setNote(pending.sura, pending.aya, field.value); pending = null; }
    };
    field.maxLength = NOTE_MAX_CHARS;
    field.addEventListener("input", () => {
        const s = getShown();
        if (!s) return;
        pending = { sura: s.sura, aya: s.aya };
        clearTimeout(timer);
        timer = setTimeout(flush, 400);
    });
    field.addEventListener("blur", flush);
    return flush;
}

function goToNote(b) {
    vp.goto(pageOfSuraAya(b.sura, b.aya));
    closeAllPanels();
    setTimeout(() => blinkAya(b.sura, b.aya), vp.transitionSpeed + 50);
}

function goToPage(page) {
    vp.goto(page);
    closeAllPanels();
}

function iconButton(cls, icon, labelKey) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `icon-btn ${cls}`;
    b.setAttribute("aria-label", t(labelKey));
    b.title = t(labelKey);
    b.dataset.icon = icon;
    return b;
}

function ayaItem(b) {
    const li = document.createElement("li");
    li.className = "note-item";

    const main = document.createElement("button");
    main.type = "button";
    main.className = "note-main";
    const label = document.createElement("span");
    label.className = "result-label";
    label.append(ayaRef(suraNames[b.sura], b.aya));
    const text = document.createElement("span");
    text.className = "note-text result-text";
    text.textContent = engine ? engine.ayaText(b.sura, b.aya, globalThis.simple) : "";
    main.append(label, text);
    if (b.note) {
        const body = document.createElement("span");
        body.className = "note-body";
        body.dir = "auto";
        body.textContent = b.note;
        main.append(body);
    }
    main.addEventListener("click", () => goToNote(b));

    const edit = iconButton("note-edit", "pen", "notes.edit");
    edit.addEventListener("click", () => openAya(b.sura, b.aya));
    const del = iconButton("note-del", "close", "notes.remove");
    del.addEventListener("click", () => removeNote(b.sura, b.aya));
    li.append(main, edit, del);
    return li;
}

function sketchItem(s) {
    const li = document.createElement("li");
    li.className = "note-item";

    const main = document.createElement("button");
    main.type = "button";
    main.className = "note-main note-main-sketch";
    const thumb = document.createElement("canvas");
    thumb.className = "note-thumb";
    const info = document.createElement("span");
    info.className = "note-sketch-info";
    const label = document.createElement("span");
    label.className = "result-label";
    label.textContent = t("notes.handwriting");
    const where = document.createElement("span");
    where.className = "note-text";
    where.textContent = `${t("notes.page")} ${localizeNumber(s.page + 1)} · ${suraNames[suraOfPage[s.page]] || ""}`;
    info.append(label, where);
    main.append(thumb, info);
    main.addEventListener("click", () => goToPage(s.page));

    const del = iconButton("note-del", "close", "notes.remove");
    del.addEventListener("click", () => {
        deleteSketch(s.page);
        repaintSketches();
        renderNotesList();
    });
    li.append(main, del);
    li._thumb = { canvas: thumb, page: s.page };
    return li;
}

export function renderNotesList() {
    const ul = document.getElementById("note-list");
    const empty = document.getElementById("note-empty");
    if (!ul) return;
    const items = [
        ...load().map(b => ({ time: b.t, li: () => ayaItem(b) })),
        ...sketchPages().map(s => ({ time: s.time, li: () => sketchItem(s) })),
    ].sort((a, b) => b.time - a.time);

    ul.innerHTML = "";
    empty.hidden = items.length > 0;
    const thumbs = [];
    for (const it of items) {
        const li = it.li();
        ul.appendChild(li);
        if (li._thumb) thumbs.push(li._thumb);
    }
    injectIcons(ul);
    // sized by CSS, so painted once they are in the document
    for (const { canvas, page } of thumbs) paintThumb(canvas, loadStrokes(page));

    const used = usedChars();
    const usage = document.getElementById("note-usage");
    usage.hidden = used === 0;
    usage.textContent = t("notes.usage")
        .replace("{used}", localizeNumber(Math.max(1, Math.round(used / 1000))))
        .replace("{max}", localizeNumber(Math.round(TOTAL_MAX / 1000)));
}

export function bindNotesUI() {
    // refresh the list each time the panel is about to open (the generic
    // [data-target] handler in panels.js does the opening)
    for (const btn of document.querySelectorAll('[data-target="panel-notes"]')) {
        btn.addEventListener("click", renderNotesList);
    }
    renderNotesList();
}
