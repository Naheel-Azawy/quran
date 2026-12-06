// Bookmarks: a list of {sura, aya} (newest first) kept under one key of the
// storage interface from native-bridge.js (SharedPreferences on Android,
// localStorage in a browser), so they survive in both.

import { injectIcons } from "./icons.js";
import { ayaRef } from "../engine/render.js";
import { storage } from "../lib/native-bridge.js";
import { t } from "./strings.js";
import { toArabicDigits } from "../lib/text-utils.js";
import { suraNames, pageOfSuraAya } from "../engine/quran-index.js";
import { closeAllPanels } from "./panels.js";
import { blinkAya } from "./navigation.js";

const KEY = "quran-bookmarks";

let vp = null;
let engine = null;
export function setViewPager(pager) { vp = pager; }
export function setEngine(e) { engine = e; }

function load() {
    try {
        const list = JSON.parse(storage.getItem(KEY) || "[]");
        if (!Array.isArray(list)) return [];
        return list.filter(b => Number.isInteger(b?.sura) && Number.isInteger(b?.aya));
    } catch (e) {
        return [];
    }
}

function save(list) {
    storage.setItem(KEY, JSON.stringify(list));
}

const same = (b, sura, aya) => b.sura === sura && b.aya === aya;

export function isBookmarked(sura, aya) {
    return load().some(b => same(b, sura, aya));
}

// Adds the aya if it is not bookmarked, removes it otherwise.
// Returns whether it is bookmarked afterwards.
export function toggleBookmark(sura, aya) {
    const list = load();
    const i = list.findIndex(b => same(b, sura, aya));
    if (i >= 0) {
        list.splice(i, 1);
    } else {
        list.unshift({ sura, aya });
    }
    save(list);
    renderBookmarkList();
    return i < 0;
}

function removeBookmark(sura, aya) {
    save(load().filter(b => !same(b, sura, aya)));
    renderBookmarkList();
}

// Mirrors the state onto the aya sheet's bookmark button.
export function syncBookmarkButton(shown) {
    const btn = document.getElementById("btn-aya-bookmark");
    if (!btn || !shown) return;
    const on = isBookmarked(shown.sura, shown.aya);
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
}

function goToBookmark(b) {
    vp.goto(pageOfSuraAya(b.sura, b.aya));
    closeAllPanels();
    setTimeout(() => blinkAya(b.sura, b.aya), vp.transitionSpeed + 50);
}

export function renderBookmarkList() {
    const ul = document.getElementById("bookmark-list");
    const empty = document.getElementById("bookmark-empty");
    if (!ul) return;
    const list = load();
    ul.innerHTML = "";
    empty.hidden = list.length > 0;
    for (const b of list) {
        const li = document.createElement("li");
        li.className = "bookmark-item";

        const main = document.createElement("button");
        main.type = "button";
        main.className = "bookmark-main";
        const label = document.createElement("span");
        label.className = "result-label";
        label.append(ayaRef(suraNames[b.sura], b.aya));
        const text = document.createElement("span");
        text.className = "bookmark-text result-text";
        text.textContent = engine ? engine.ayaText(b.sura, b.aya, globalThis.simple) : "";
        main.append(label, text);
        main.addEventListener("click", () => goToBookmark(b));

        const del = document.createElement("button");
        del.type = "button";
        del.className = "icon-btn bookmark-del";
        del.setAttribute("aria-label", t("bookmarks.remove"));
        del.title = t("bookmarks.remove");
        del.dataset.icon = "close";
        del.addEventListener("click", () => removeBookmark(b.sura, b.aya));

        li.append(main, del);
        ul.appendChild(li);
    }
    injectIcons(ul);
}

export function bindBookmarksUI() {
    // refresh the list each time the panel is about to open (the generic
    // [data-target] handler in panels.js does the opening)
    for (const btn of document.querySelectorAll('[data-target="panel-bookmarks"]')) {
        btn.addEventListener("click", renderBookmarkList);
    }
    renderBookmarkList();
}
