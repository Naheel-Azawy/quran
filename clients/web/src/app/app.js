import { injectIcons } from "./icons.js";
import { loadQuranEngine } from "../engine/quran-engine.js";
import {
    TOTAL_PAGES, buildIndex,
    suraNames, suraOfPage, suraAyaCount, pageOfSuraAya, stepAya,
} from "../engine/quran-index.js";
import { loadRenderAssets, render, ayaRef } from "../engine/render.js";
import { calibratePage, verifyPage } from "../engine/fit.js";
import { applyLayoutCss } from "../engine/layout.js";
import ViewPager from "../components/viewpager.js";
import PinchZoom from "../components/pinch-zoom.js";
import { bindSheetGestures } from "./sheet-gesture.js";
import { morph } from "./sheet.js";
import * as notes from "./notes.js";
import * as sketch from "./sketch.js";
import { initTips, showTips, isTipsOpen } from "./tips.js";
import { initConsentDialog } from "./consent.js";
import { storage } from "../lib/native-bridge.js";
import { t, localizeNumber, applyDocumentLanguage, applyTranslations } from "./strings.js";
import * as audio from "./audio.js";
import * as tafsir from "./tafsir.js";
import { initTafsirOffline } from "./tafsir-offline.js";
import { initAudioOffline } from "./audio-offline.js";
import { initAbout } from "./about.js";
import { keepScreenOn } from "./wake-lock.js";
import { recover, startWatchdog, startupDone } from "./recovery.js";
import { openPanel, closeAllPanels, theme_set, computePagesPerView, updateFontSize, bindPanelsUI } from "./panels.js";
import {
    renderSuraList, syncStatus, bindNavigationUI, cacheNavigationDom,
    setViewPager as setNavViewPager, setEngine as setNavEngine,
} from "./navigation.js";

async function handle_pwa() {
    if ("serviceWorker" in navigator) {
        try {
            // A new build's service worker takes over at once (sw.js); reload
            // once so the page and the files it asks for are the same build.
            // Not on a first visit, when there was nothing to replace.
            let reloaded = !navigator.serviceWorker.controller;
            navigator.serviceWorker.addEventListener("controllerchange", () => {
                if (reloaded) return;
                reloaded = true;
                location.reload();
            });
            // updateViaCache "none": the browser never serves sw.js itself
            // from its HTTP cache, so a new build is noticed straight away
            const reg = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
            console.log("SW registered: ", reg);
        } catch (e) {
            console.log("SW registration failed: ", e);
        }
    }
}

async function loadFont() {
    const font = storage.getItem("quran-font") || "me_quran";
    if (document.fonts) {
        await document.fonts.load(`13px "${font}"`);
    }
    // document.getElementById("font-select").value = font;
    document.documentElement.style.setProperty("--quran-font", `"${font}"`);
}

// ---------- aya under the pointer ----------

let hoveredAya = ""; // "sura:aya" of the aya whose fragments carry .hl

function hoverAya(el) {
    const key = el ? `${el.dataset.sura}:${el.dataset.aya}` : "";
    const output = document.getElementById("output");
    // (a re-rendered page has lost its marks, so the same key is not enough)
    if (key === hoveredAya && (!key || output.querySelector(".aya.hl"))) return;
    hoveredAya = key;
    for (const f of output.querySelectorAll(".aya.hl")) f.classList.remove("hl");
    if (!el) return;
    for (const f of output.querySelectorAll(
        `.aya[data-sura="${el.dataset.sura}"][data-aya="${el.dataset.aya}"]`)) {
        f.classList.add("hl");
    }
}

// ---------- aya detail ----------

let ayaShown = null; // {sura, aya} last opened in panel-aya, for btn-play-from-aya

function showAya(sura, aya) {
    ayaShown = { sura, aya };
    updateAyaPanelContent();
    openPanel("panel-aya");
}

function stepShownAya(delta) {
    if (!ayaShown) return;
    const loc = stepAya(ayaShown.sura, ayaShown.aya, delta);
    if (!loc) return;
    ayaShown = loc;
    updateAyaPanelContent();
}

// Redraws panel-aya's contents for whichever {sura, aya} is currently
// shown, without touching the panel's own open/close state -- used both
// by showAya() (first open) and by the in-panel prev/next buttons (which
// should update in place, not re-trigger the open animation).
function updateAyaPanelContent() {
    if (!ayaShown) return;
    flushNote();
    const { sura, aya } = ayaShown;
    morph(() => {
        document.getElementById("aya-title").replaceChildren(ayaRef(suraNames[sura], aya));
        document.getElementById("aya-text").textContent =
            engineRef.ayaText(sura, aya, globalThis.simple);
        document.getElementById("aya-nav-label").textContent =
            `${localizeNumber(aya + 1)} / ${localizeNumber(suraAyaCount[sura] || 0)}`;

        tafsir.updateAyaEditionFieldLabel();
        notes.syncNoteButton(ayaShown);
        if (!tafsir.hasAyaEditionChoice()) {
            document.getElementById("aya-tafsir-section").hidden = true;
        }
    });
    // (outside morph(): it runs its own morphs as the text arrives)
    if (tafsir.hasAyaEditionChoice()) tafsir.loadTafsirForShown();
}

let flushNote = () => {};  // saves a note typed in the aya sheet but not yet stored

let engineRef = null; // set once loadQuranEngine() resolves, read by updateAyaPanelContent

async function main() {
    // Before anything else -- in particular before ViewPager reads
    // #output's computed direction, and before injectIcons()/panel
    // markup might get measured -- so layout never briefly starts in the
    // wrong direction for the current language.
    applyDocumentLanguage();
    applyLayoutCss(); // the page width #output is sized from, see layout.js

    injectIcons();
    applyTranslations();
    cacheNavigationDom();

    const output = document.getElementById("output");
    output.innerHTML = `<h2>${t("app.loading")}</h2>`;

    // quran.wasm is built directly into build/web/ by the top-level
    // emcc rule in clients/web/web.mk (see build/web/quran.wasm), not shipped as a
    // webpack-managed static resource -- fetch it from the site root.
    const engine = await loadQuranEngine("quran.wasm");
    engineRef = engine;

    await loadRenderAssets();
    initConsentDialog();

    // ---------- initial state ----------

    // (anything that is not a page number -- stored by an older build, or
    // damaged -- starts at the first page instead of an empty screen)
    const storedPage = Number(storage.getItem("quran-page"));
    globalThis.page = Number.isInteger(storedPage) && storedPage >= 0 && storedPage < TOTAL_PAGES
        ? storedPage : 0;
    globalThis.simple = storage.getItem("quran-simple") !== undefined
        ? storage.getItem("quran-simple") == "true" : false;

    tafsir.setAyaProvider(() => ayaShown);

    // ---------- build index, then wire everything up ----------

    // output.innerHTML = `<h2>${t("app.buildingIndex")}</h2>`;
    await new Promise(r => requestAnimationFrame(r)); // let the message paint
    buildIndex(engine);

    setNavEngine(engine);
    notes.setEngine(engine);
    renderSuraList();
    audio.populateServerSelect();
    audio.populateReaderSelect();
    tafsir.populateTafsirServerSelect();
    await tafsir.initTafsirEditionDefault();
    document.getElementById("autoadvance-toggle").checked = audio.audioState.autoAdvance;
    audio.updateAudioUI();

    theme_set(storage.getItem("quran-theme") || "black");
    handle_pwa();
    keepScreenOn();

    let pagesPerView = computePagesPerView();
    output.classList.toggle("two-page", pagesPerView === 2);
    updateFontSize(pagesPerView);
    await loadFont();
    document.getElementById("simple-toggle").checked = globalThis.simple;
    output.innerHTML = "";

    let zoom = null;
    const vp = new ViewPager({
        parent:       output,
        initPage:     globalThis.page,
        totalPages:   TOTAL_PAGES,
        pagesPerView: pagesPerView,
        keyboard:     true,
        // arrow keys must not turn pages behind an open panel or while typing
        keyboardGuard: () => isTipsOpen()
            || !!document.querySelector(".overlay-panel:not([hidden])")
            || (document.activeElement && ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)),
        scrubLabel:   page => ({ title: localizeNumber(page + 1), subtitle: suraNames[suraOfPage[page]] || "" }),
        pageRenderer: index => {
            const div = render(engine, index, globalThis.simple);
            notes.applyMarks(div);
            sketch.attachPage(div, index);
            requestAnimationFrame(() => {
                calibratePage(div); verifyPage(div); // by now in the document, at its real size
                audio.applyPlayingHighlight();
            });
            return div;
        },
        onChange: (page, nav) => {
            page = Math.max(0, Math.min(TOTAL_PAGES - 1, page));
            zoom?.reset();                  // not defined yet during the pager's own first call
            globalThis.page = page;
            storage.setItem("quran-page", page);
            sketch.pageChanged();
            syncStatus(page, nav);

            if (!audio.consumeProgrammaticNav() && audio.audioState.sura != null) {
                // a real user navigation (swipe, prev/next page, sura
                // select, page jump, search result...): follow only if it
                // happens to land them back on the playing page
                audio.setFollowPlayback(vp.isVisible(pageOfSuraAya(audio.audioState.sura, audio.audioState.aya)));
            }
            // the mini player only names the playing aya while it is off screen
            audio.updateMiniPlayer();
        },
    });

    // Pinch zoom on the reader only; the browser's own zoom is off (see index.html).
    PinchZoom.blockBrowserGestures();
    zoom = new PinchZoom({
        area:           output,
        getTarget:      () => vp.currentCell(),
        canStart:       () => !vp.locked,
        onGestureStart: () => vp.cancelSwipe(),
    });
    sketch.setZoomSource(() => zoom.s);
    audio.setViewPager(vp);
    setNavViewPager(vp);
    notes.setViewPager(vp);
    notes.setOpenAya(showAya);

    output.addEventListener("click", e => {
        const el = e.target.closest(".aya");
        if (el) showAya(Number(el.dataset.sura), Number(el.dataset.aya));
    });

    // Touch screens: a long press behaves exactly like a click. The browser
    // reports it as "contextmenu"; text selection is off in CSS.
    const coarse = window.matchMedia("(pointer: coarse)");
    let swallowClickUntil = 0;
    output.addEventListener("contextmenu", e => {
        if (!coarse.matches) return;
        e.preventDefault();
        const el = e.target.closest(".aya");
        if (!el) return;
        swallowClickUntil = performance.now() + 600;
        showAya(Number(el.dataset.sura), Number(el.dataset.aya));
    });
    // the release after a long press must not hit what the sheet now covers
    document.addEventListener("click", e => {
        if (performance.now() < swallowClickUntil) {
            e.stopPropagation();
            e.preventDefault();
        }
    }, true);
    bindSheetGestures();

    // An aya that runs over several lines is one span per line (see
    // balanceSpans in render.js), so :hover alone would light up one line of
    // it; mark every fragment instead.
    // Only where there is a pointer that hovers. A touch screen sends a
    // mouseover with the tap, and iOS then treats a tap that changed what is
    // on screen as "the hover" and withholds the click until a second tap.
    // The :hover rules in style.css are gated the same way, on (hover: hover).
    if (window.matchMedia("(hover: hover)").matches) {
        output.addEventListener("mouseover", e => hoverAya(e.target.closest(".aya")));
        output.addEventListener("mouseleave", () => hoverAya(null));
    }

    bindPanelsUI();
    bindNavigationUI();
    audio.bindAudioUI();
    tafsir.bindTafsirUI();
    initTafsirOffline();
    initAudioOffline();
    initAbout();

    document.getElementById("simple-toggle").addEventListener("change", e => {
        globalThis.simple = e.target.checked;
        storage.setItem("quran-simple", globalThis.simple);
        vp.reload();
    });

    document.getElementById("btn-aya-prev").addEventListener("click", () => stepShownAya(-1));
    document.getElementById("btn-aya-next").addEventListener("click", () => stepShownAya(1));
    document.getElementById("btn-play-from-aya").addEventListener("click", async () => {
        if (!ayaShown) return;
        // once audio has started, get the panel out of the way so the
        // highlighted aya is visible (stays open if consent was declined)
        if (await audio.playAya(ayaShown.sura, ayaShown.aya)) closeAllPanels();
    });

    document.getElementById("btn-aya-copy").addEventListener("click", async () => {
        if (!ayaShown) return;
        const { sura, aya } = ayaShown;
        const text = `${engineRef.ayaText(sura, aya, globalThis.simple)}\n(${suraNames[sura]} ${aya + 1})`;
        let ok = false;
        try {
            await navigator.clipboard.writeText(text);
            ok = true;
        } catch (e) {
            // clipboard API needs a secure context; fall back to the old route
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.cssText = "position:fixed;opacity:0";
            document.body.appendChild(ta);
            ta.select();
            try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
            ta.remove();
        }
        const label = document.getElementById("aya-copy-label");
        label.textContent = ok ? t("aya.copied") : t("aya.copy");
        setTimeout(() => { label.textContent = t("aya.copy"); }, 1500);
    });

    notes.bindNotesUI();
    sketch.initSketch({ outputEl: output, onChange: notes.renderNotesList });
    flushNote = notes.bindNoteField(() => ayaShown);
    window.addEventListener("pagehide", flushNote);
    document.addEventListener("visibilitychange", () => { if (document.hidden) flushNote(); });
    document.getElementById("btn-aya-note").addEventListener("click", () => {
        if (!ayaShown) return;
        flushNote();
        notes.toggleNote(ayaShown.sura, ayaShown.aya);
        morph(() => notes.syncNoteButton(ayaShown));
        if (window.matchMedia("(pointer: fine)").matches &&
            notes.isNoted(ayaShown.sura, ayaShown.aya)) {
            document.getElementById("aya-note").focus();
        }
    });

    initTips();
    document.getElementById("btn-show-tips").addEventListener("click", () => {
        closeAllPanels();
        showTips();
    });

    window.addEventListener("resize", () => {
        if (document.activeElement && document.activeElement.id == "page-input") {
            return;
        }
        const newPagesPerView = computePagesPerView();
        if (newPagesPerView !== pagesPerView) {
            pagesPerView = newPagesPerView;
            output.classList.toggle("two-page", pagesPerView === 2);
            vp.setPagesPerView(pagesPerView);
        }
        updateFontSize(pagesPerView);
        vp.reload();
    });

    // handy for debugging from devtools
    Object.assign(globalThis, { vp, search: engine.search });
    startupDone();
}

startWatchdog();
main().catch(recover);
