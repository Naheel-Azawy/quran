// Whole-edition offline copies of tafsir/translation books (Android only),
// managed from the "Tafsir books" page reached from the settings.
//
// The unit is the full book: 114 surah files, downloaded one after another
// from the selected server (with the same consent and failover as a single
// ayah request) into the app's private storage. Several books can be
// queued; they download one at a time. Nothing is downloaded unless the
// user presses a button, and a book is usable offline only once all 114
// files and the ".complete" marker exist. An interrupted or cancelled
// download keeps the files already stored and resumes from them.
//
// Lookups made by tafsir.js go through the provider registered below and
// fall back to the network whenever an edition or file is not available
// locally, so the browser build (no native files) behaves as before.

import {
    hasNativeFiles, nativeFileExists, nativeFileWrite, nativeFileDelete,
    nativeFileSize, nativeDownloadFile, nativeFileRead,
} from "../lib/native-bridge.js";
import {
    requestWithFailover, setOfflineProvider, setDownloadedChecker, ayahTextFromSurahData,
    ensureTafsirEditionsLoaded, groupEditionsByLanguage, capitalizeLang,
    editionMatchesFilter, makeEditionSectionHeader,
} from "./tafsir.js";
import { askChoice } from "./consent.js";
import { t } from "./strings.js";
import { makeProgressBar, startActivity, updateActivity, endActivity } from "./activity.js";

const SURAH_COUNT = 114;

function safeSlug(slug) { return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug || ""); }
const dirOf = slug => `tafsir/${slug}`;
const fileOf = (slug, sura) => `tafsir/${slug}/${sura + 1}.json`;
const markerOf = slug => `tafsir/${slug}/.complete`;

// ---------- local lookup ----------

const completeCache = new Map();     // slug -> boolean
function isComplete(slug) {
    if (!safeSlug(slug)) return false;
    if (!completeCache.has(slug)) completeCache.set(slug, nativeFileExists(markerOf(slug)));
    return completeCache.get(slug);
}

// One parsed surah is kept: the ayahs of a surah are read one after another.
let surahCache = { key: "", data: null };

async function localLookup(edition, sura, aya) {
    if (!isComplete(edition)) return null;
    const key = `${edition}/${sura}`;
    if (surahCache.key !== key) {
        const r = await nativeFileRead(fileOf(edition, sura));
        if (!r?.ok) return null;
        try { surahCache = { key, data: JSON.parse(r.text) }; } catch (e) { return null; }
    }
    return ayahTextFromSurahData(surahCache.data, aya);
}

// ---------- download ----------

let active = null;   // { slug, done, cancelled, error }
const queue = [];    // slugs waiting for their turn

function sizeLabel(bytes) {
    const mb = bytes / (1024 * 1024);
    return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

async function downloadEdition(slug, onProgress) {
    for (let sura = 0; sura < SURAH_COUNT; ++sura) {
        if (active.cancelled) return "cancelled";
        onProgress(sura);
        if (nativeFileExists(fileOf(slug, sura))) continue;

        const res = await requestWithFailover(async server => {
            const r = await nativeDownloadFile(`${server.base}/${slug}/${sura + 1}.json`, fileOf(slug, sura));
            if (r?.ok) return { value: true };
            // Like the per-ayah lookup, 404 means "this book has nothing here".
            if (r?.status === 404) return nativeFileWrite(fileOf(slug, sura), "[]")
                ? { value: true } : { failed: t("tafsir.offline.error.disk") };
            if (r?.status === -4) return { failed: t("tafsir.offline.error.disk") };
            return { failed: r?.status > 0
                ? t("tafsir.error.fetchFailed", { status: r.status })
                : t("tafsir.error.network") };
        });
        if (res.denied) return "denied";
        if ("error" in res) { active.error = res.error; return "failed"; }
    }
    if (!nativeFileWrite(markerOf(slug), String(Date.now()))) { active.error = t("tafsir.offline.error.disk"); return "failed"; }
    return "complete";
}

// ---------- books page ----------

const el = id => document.getElementById(id);
let editions = null;      // edition list, once loaded
let message = "";

function bookState(slug) {
    if (active?.slug === slug) return "downloading";
    if (queue.includes(slug)) return "queued";
    if (isComplete(slug)) return "complete";
    return nativeFileSize(dirOf(slug)) > 0 ? "partial" : "none";
}

function makeButton(label, cls, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
}

// Fills one row's status text and buttons from the current state.
function fillRow(row, slug) {
    const state = bookState(slug);
    let status = "";
    const buttons = [];
    if (state === "downloading") {
        status = t("tafsir.offline.progress", { done: active.done, total: SURAH_COUNT });
        buttons.push(makeButton(t("common.cancel"), "btn-secondary", () => { active.cancelled = true; }));
    } else if (state === "queued") {
        status = t("tafsir.offline.queued");
        buttons.push(makeButton(t("common.cancel"), "btn-secondary", () => dequeue(slug)));
    } else if (state === "complete") {
        status = t("tafsir.offline.stored", { size: sizeLabel(nativeFileSize(dirOf(slug))) });
        buttons.push(makeButton(t("tafsir.offline.delete"), "btn-danger", () => deleteBook(slug)));
    } else if (state === "partial") {
        status = t("tafsir.offline.partial", { size: sizeLabel(nativeFileSize(dirOf(slug))) });
        buttons.push(makeButton(t("tafsir.offline.resume"), "btn-primary", () => enqueue(slug)));
        buttons.push(makeButton(t("tafsir.offline.delete"), "btn-danger", () => deleteBook(slug)));
    } else {
        buttons.push(makeButton(t("tafsir.offline.download"), "btn-primary", () => enqueue(slug)));
    }
    if (row._bar) {
        row._bar.el.hidden = state !== "downloading";
        if (state === "downloading") row._bar.set(active.done / SURAH_COUNT);
    }
    row.querySelector(".book-status").textContent = status;
    row.querySelector(".book-status").hidden = !status;
    row.querySelector(".book-actions").replaceChildren(...buttons);
}

function makeRow(ed, showLang) {
    const row = document.createElement("div");
    row.className = "book-row";
    row.dataset.slug = ed.slug;
    const info = document.createElement("div");
    info.className = "book-info";
    const name = document.createElement("span");
    name.className = "book-name";
    name.textContent = showLang && ed.lang ? `${ed.name} (${capitalizeLang(ed.lang)})` : ed.name;
    const status = document.createElement("span");
    status.className = "book-status";
    const bar = makeProgressBar();
    bar.el.hidden = true;
    row._bar = bar;
    info.append(name, status, bar.el);
    const actions = document.createElement("div");
    actions.className = "book-actions";
    row.append(info, actions);
    fillRow(row, ed.slug);
    return row;
}

function refreshRows(slug) {
    for (const row of el("books-list").querySelectorAll(`[data-slug="${slug}"]`)) fillRow(row, slug);
}

function panelOpen() { return !el("panel-tafsir-books").hidden; }

function renderSummary() {
    if (!editions) { el("books-summary").textContent = ""; return; }
    const count = editions.filter(ed => isComplete(ed.slug)).length;
    el("books-summary").textContent = t("tafsir.books.summary",
        { count, size: sizeLabel(nativeFileSize("tafsir")) });
    const msg = el("books-message");
    msg.textContent = message;
    msg.hidden = !message;
}

// Full redraw: used when a book enters or leaves the "Downloaded" section.
function render() {
    if (!panelOpen()) return;
    const list = el("books-list");
    const scroll = list.scrollTop;
    list.replaceChildren();
    renderSummary();
    if (!editions) {
        const p = document.createElement("p");
        p.className = "edition-picker-status";
        p.textContent = t("tafsir.editionsLoading");
        list.appendChild(p);
        return;
    }
    const q = el("books-filter").value.trim().toLowerCase();
    const shown = editions.filter(ed => editionMatchesFilter(ed, q));
    const mine = shown.filter(ed => bookState(ed.slug) !== "none");
    if (mine.length) {
        list.appendChild(makeEditionSectionHeader(t("tafsir.books.downloaded")));
        for (const ed of mine) list.appendChild(makeRow(ed, true));
    }
    for (const { lang, editions: group } of groupEditionsByLanguage(shown)) {
        list.appendChild(makeEditionSectionHeader(capitalizeLang(lang)));
        for (const ed of group) list.appendChild(makeRow(ed, false));
    }
    if (!shown.length) {
        const p = document.createElement("p");
        p.className = "edition-picker-status";
        p.textContent = t("tafsir.noResults");
        list.appendChild(p);
    }
    list.scrollTop = scroll;
}

// ---------- queue ----------

let pumping = false;

function enqueue(slug) {
    if (!safeSlug(slug) || bookState(slug) === "downloading" || queue.includes(slug)) return;
    message = "";
    queue.push(slug);
    render();
    pump();
}

function dequeue(slug) {
    const i = queue.indexOf(slug);
    if (i >= 0) queue.splice(i, 1);
    render();
}

async function pump() {
    if (pumping) return;
    pumping = true;
    while (queue.length) {
        const slug = queue.shift();
        active = { slug, done: 0, cancelled: false, error: "" };
        const label = done => t("tafsir.offline.activity", {
            name: editions?.find(ed => ed.slug === slug)?.name ?? slug, done, total: SURAH_COUNT });
        startActivity("tafsir-dl", label(0), 0);
        render();
        const outcome = await downloadEdition(slug, done => {
            active.done = done;
            updateActivity("tafsir-dl", { fraction: done / SURAH_COUNT, label: label(done) });
            if (panelOpen()) refreshRows(slug);
        });
        endActivity("tafsir-dl");
        const error = active.error;
        active = null;
        completeCache.delete(slug);
        if (surahCache.key.startsWith(`${slug}/`)) surahCache = { key: "", data: null };
        if (outcome === "failed" || outcome === "denied") {
            // A server or storage problem would repeat for every queued book.
            queue.length = 0;
            message = outcome === "denied" ? t("tafsir.error.consentDenied")
                                           : t("tafsir.offline.failed", { reason: error });
        }
    }
    pumping = false;
    render();
}

async function deleteBook(slug) {
    if (!safeSlug(slug) || bookState(slug) === "downloading") return;
    const choice = await askChoice("tafsir", {
        message: t("tafsir.offline.deleteConfirm"),
        label: editions?.find(ed => ed.slug === slug)?.name ?? slug,
        remember: null,
        no: t("common.cancel"),
        yes: t("tafsir.offline.delete"),
    });
    if (choice !== "yes") return;
    nativeFileDelete(dirOf(slug));
    completeCache.delete(slug);
    surahCache = { key: "", data: null };
    render();
}

export function initTafsirOffline() {
    if (!hasNativeFiles) return;
    setOfflineProvider(localLookup);
    setDownloadedChecker(isComplete);
    el("tafsir-books-group").hidden = false;
    el("btn-tafsir-books").addEventListener("click", () => {
        message = "";
        render();
        if (!editions) ensureTafsirEditionsLoaded().then(list => { editions = list; render(); });
    });
    el("books-filter").addEventListener("input", render);
}
