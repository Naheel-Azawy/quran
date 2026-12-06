import { ensureServerConsent, askChoice, hasServerConsent, grantServerConsent } from "./consent.js";
import { openPanel, goBackInOverlay } from "./panels.js";
import { morph } from "./sheet.js";
import { storage, fetchText } from "../lib/native-bridge.js";
import { startActivity, endActivity } from "./activity.js";
import { t } from "./strings.js";

// Mirrors of the same spa5k/tafsir_api repo -- only the base URL differs,
// editions/slugs are identical across all of them. The order is the failover
// order. jsDelivr is listed three times because its hostnames are served by
// different CDNs; raw.githubusercontent.com is independent of it. GitHack,
// Statically and Gitloaf were removed: they no longer answered.
export const TAFSIR_SERVERS = {
    jsdelivr: {
        name: "jsDelivr (cdn.jsdelivr.net)",
        base: "https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir",
    },
    fastly: {
        name: "jsDelivr Fastly (fastly.jsdelivr.net)",
        base: "https://fastly.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir",
    },
    gcore: {
        name: "jsDelivr Gcore (gcore.jsdelivr.net)",
        base: "https://gcore.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir",
    },
    githubusercontent: {
        name: "GitHub (raw.githubusercontent.com)",
        base: "https://raw.githubusercontent.com/spa5k/tafsir_api/main/tafsir",
    },
};

function tafsirServerStorageKey() { return "quran-tafsir-server"; }
function tafsirEditionStorageKey() { return "quran-tafsir-edition"; }
function tafsirCustomServersStorageKey() { return "quran-tafsir-custom-servers"; }

function loadCustomTafsirServers() {
    try {
        const list = JSON.parse(storage.getItem(tafsirCustomServersStorageKey()) || "[]");
        return Array.isArray(list) ? list : [];
    } catch (e) {
        return [];
    }
}

function saveCustomTafsirServers(list) {
    storage.setItem(tafsirCustomServersStorageKey(), JSON.stringify(list));
}

// Merges the built-in mirrors with any servers the user has added; custom
// entries are keyed by their own URL so re-adding the same server later
// reuses the same consent decision instead of asking again.
export function allTafsirServers() {
    const map = {};
    for (const key of Object.keys(TAFSIR_SERVERS)) map[key] = TAFSIR_SERVERS[key];
    for (const c of loadCustomTafsirServers()) map[c.id] = { name: c.name, base: c.base, custom: true };
    return map;
}

const initTafsirServers = allTafsirServers();
const savedTafsirServer = storage.getItem(tafsirServerStorageKey());
const initTafsirServerKey = (savedTafsirServer in initTafsirServers)
    ? savedTafsirServer : Object.keys(TAFSIR_SERVERS)[0];

export const tafsirState = {
    server: initTafsirServerKey,
    // left empty until the edition list is fetched; initTafsirEditionDefault()
    // fills this in with the first available edition if nothing was saved before
    edition: storage.getItem(tafsirEditionStorageKey()) || "",
};

function tafsirTextToPlain(html) {
    if (!html) return "";
    return String(html)
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, "&")
        .trim();
}

// ---------- server failover ----------
//
// Every request goes through requestWithFailover(). It tries the selected
// server; when that fails (network error, HTTP error other than 404, or an
// unreadable body) it proposes the next server that has not been tried yet
// and asks the user to confirm, unless the user chose "don't ask again"
// earlier. A server that answers after a switch becomes the selected one.

const FAILOVER_AUTO_KEY = "quran-tafsir-failover-auto";

export function isFailoverAutomatic() { return storage.getItem(FAILOVER_AUTO_KEY) === "1"; }

// Picks the next untried server, preferring ones the user already approved.
function nextServerCandidate(servers, tried) {
    const ids = Object.keys(servers).filter(id => !tried.has(id));
    return ids.find(id => hasServerConsent("tafsir", id)) ?? ids[0] ?? null;
}

// op(serverInfo) resolves { value } on success or { failed: message } when
// this server could not serve the request. Resolves with
// { value } | { denied: true } | { error: message }.
export async function requestWithFailover(op) {
    const servers = allTafsirServers();
    const tried = new Set();
    let current = tafsirState.server;
    if (!servers[current]) return { error: t("tafsir.error.noServer") };

    const first = servers[current];
    if (!await ensureServerConsent("tafsir", current, first.name, first.base)) return { denied: true };

    let lastError = "";
    for (;;) {
        tried.add(current);
        const res = await op(servers[current]);
        if ("value" in res) {
            if (current !== tafsirState.server) switchTafsirServer(current);
            return { value: res.value };
        }
        lastError = res.failed;

        // Another request may already have switched servers while this one failed.
        let next = (tafsirState.server !== current && !tried.has(tafsirState.server)
                    && servers[tafsirState.server]) ? tafsirState.server : null;
        if (!next) {
            next = nextServerCandidate(servers, tried);
            if (!next) return { error: lastError };
            if (!isFailoverAutomatic()) {
                const choice = await askChoice("tafsir", {
                    message: t("tafsir.failover.message", { server: servers[current].name }),
                    label: servers[next].name,
                    url: servers[next].base,
                    no: t("tafsir.failover.no"),
                    yes: t("tafsir.failover.yes"),
                    remember: t("tafsir.failover.remember"),
                });
                if (choice === "no") return { error: lastError };
                if (choice === "remember") storage.setItem(FAILOVER_AUTO_KEY, "1");
            }
            // Accepting the suggestion is the consent for that server (this session).
            grantServerConsent("tafsir", next, false);
        }
        current = next;
    }
}

function switchTafsirServer(id) {
    tafsirState.server = id;
    storage.setItem(tafsirServerStorageKey(), id);
    populateTafsirServerSelect();
}

// ---------- ayah lookup ----------

// Surah files are either a bare list of { ayah, text } entries or an
// object holding that list under "ayahs".
export function ayahTextFromSurahData(data, aya) {
    const list = Array.isArray(data) ? data : data?.ayahs;
    if (!Array.isArray(list)) return null;
    const entry = list.find(e => Number(e?.ayah) === aya + 1);
    return entry ? tafsirTextToPlain(entry.text ?? entry.tafsir ?? entry.content ?? "") : "";
}

// Optional source of locally stored editions (Android only): async
// (edition, sura, aya) => string | null, null meaning "not available offline".
let offlineProvider = null;
export function setOfflineProvider(fn) { offlineProvider = fn; }

// (slug) => whether a full offline copy exists; set only where copies can exist.
let downloadedChecker = null;
export function setDownloadedChecker(fn) { downloadedChecker = fn; }

// Fetches the tafsir/translation text for one ayah: from the local copy
// when the edition was downloaded, otherwise from the selected server
// (gated behind the user's consent, with failover to another server).
// Takes an explicit edition so the aya panel's own quick picker can
// differ from the settings default.
export async function fetchTafsirFor(sura, aya, edition) {
    if (offlineProvider) {
        try {
            const local = await offlineProvider(edition, sura, aya);
            if (local !== null && local !== undefined) return { text: local };
        } catch (e) {
            console.warn("Offline tafsir lookup failed, using the network:", e);
        }
    }

    const res = await requestWithFailover(async server => {
        try {
            const r = await fetchText(`${server.base}/${edition}/${sura + 1}/${aya + 1}.json`);
            if (r.status === 404) return { value: "" };
            if (!r.ok) return { failed: t("tafsir.error.fetchFailed", { status: r.status }) };
            const data = JSON.parse(r.body);
            return { value: tafsirTextToPlain(data?.text ?? data?.tafsir ?? data?.content ?? "") };
        } catch (e) {
            console.warn("Tafsir fetch failed:", e);
            return { failed: t("tafsir.error.network") };
        }
    });
    if (res.denied) return { denied: true };
    if ("error" in res) return { error: res.error };
    return { text: res.value };
}

// The edition list (slug/name/lang) is self-hosted alongside the app --
// a shrunk copy of the upstream tafsir_api's own /editions.json, with
// Arabic-language entries' names pre-translated into Arabic. Being
// same-origin (bundled in res/, same as the app shell itself -- inside
// the APK's assets on Android), listing available tafsirs/translations
// never needs the external-server consent flow or the native-fetch
// bridge; only fetching a specific ayah's actual tafsir text (from
// whichever mirror is picked above) does.
let tafsirEditionsPromise = null;

function fetchTafsirEditions() {
    if (!tafsirEditionsPromise) {
        tafsirEditionsPromise = fetch("res/editions.json")
            .then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then(list => Array.isArray(list) ? list : [])
            .catch(e => {
                console.warn("Tafsir editions fetch failed:", e);
                tafsirEditionsPromise = null; // allow a retry later
                throw e;
            });
    }
    return tafsirEditionsPromise;
}

let tafsirEditionsList = null; // null = not yet loaded, [] = loaded but empty/failed
let tafsirEditionsLoadPromise = null;

export function ensureTafsirEditionsLoaded() {
    if (tafsirEditionsList) return Promise.resolve(tafsirEditionsList);
    if (!tafsirEditionsLoadPromise) {
        tafsirEditionsLoadPromise = fetchTafsirEditions()
            .then(list => { tafsirEditionsList = list; return list; })
            .catch(() => { tafsirEditionsList = []; return []; });
    }
    return tafsirEditionsLoadPromise;
}

function findEdition(slug) {
    return (tafsirEditionsList || []).find(ed => ed.slug === slug) || null;
}

export function capitalizeLang(lang) {
    return lang ? lang.charAt(0).toUpperCase() + lang.slice(1) : lang;
}

function editionFieldLabel(slug) {
    if (!slug) return t("tafsir.ayaOnly");
    const ed = findEdition(slug);
    return ed ? ed.name : slug;
}

function updateSettingsEditionFieldLabel() {
    document.querySelector("#tafsir-edition-select .edition-field-label").textContent =
        tafsirState.edition ? editionFieldLabel(tafsirState.edition) : t("tafsir.chooseEdition");
}

export function updateAyaEditionFieldLabel() {
    document.querySelector("#aya-tafsir-edition .edition-field-label").textContent =
        editionFieldLabel(ayaEditionChoice);
    // the aya sheet's Tafsir button mirrors whether tafsir is showing
    const btn = document.getElementById("btn-aya-tafsir");
    if (btn) {
        btn.setAttribute("aria-pressed", String(!!ayaEditionChoice));
        btn.classList.toggle("active", !!ayaEditionChoice);
    }
}

// Loads the edition list (if needed) and makes sure tafsirState.edition
// points at something real -- falling back to the first available
// edition the first time the app runs, or if a previously-saved slug no
// longer exists in the list.
export async function initTafsirEditionDefault() {
    const list = await ensureTafsirEditionsLoaded();
    if (list.length && (!tafsirState.edition || !list.some(ed => ed.slug === tafsirState.edition))) {
        tafsirState.edition = list[0].slug;
        storage.setItem(tafsirEditionStorageKey(), tafsirState.edition);
    }
    updateSettingsEditionFieldLabel();
    updateAyaEditionFieldLabel();
}

// Small persistent memory of the last few editions actually used, shown
// pinned at the top of the picker (most recent first) so a frequently-read
// tafsir/translation doesn't need re-hunting through the full
// language-grouped list every time.
const RECENT_EDITIONS_KEY = "quran-tafsir-recent-editions";
const MAX_RECENT_EDITIONS = 5;

function loadRecentEditions() {
    try {
        const list = JSON.parse(storage.getItem(RECENT_EDITIONS_KEY) || "[]");
        return Array.isArray(list) ? list : [];
    } catch (e) {
        return [];
    }
}

function rememberEditionUse(slug) {
    if (!slug) return; // "aya only" isn't a real edition -- nothing to remember
    const list = loadRecentEditions().filter(s => s !== slug);
    list.unshift(slug);
    storage.setItem(RECENT_EDITIONS_KEY, JSON.stringify(list.slice(0, MAX_RECENT_EDITIONS)));
}

// ---------- aya panel edition state ----------

let ayaEditionChoice = ""; // "" = aya text only; otherwise the edition slug currently shown below it
let tafsirRequestSeq = 0;  // guards against a stale response landing after the user navigated on

// app.js provides this so tafsir.js can find out which {sura, aya} is
// currently open in the aya panel, without the two modules needing to
// share that state directly.
let ayaProvider = () => null;
export function setAyaProvider(fn) { ayaProvider = fn; }

// The aya sheet's Tafsir button: one tap shows the tafsir/translation
// edition used last (or asks which one on the very first use); a second tap
// hides it again. The choice stays while the user steps through ayas and
// taps new ones, so reading tafsir aya after aya needs no repeated taps.
export function toggleAyaTafsir() {
    if (ayaEditionChoice) {
        ayaEditionChoice = "";
        tafsirRequestSeq++;
        morph(() => { document.getElementById("aya-tafsir-section").hidden = true; });
        updateAyaEditionFieldLabel();
        return;
    }
    if (!tafsirState.edition) {
        openEditionPicker("aya");
        return;
    }
    ayaEditionChoice = tafsirState.edition;
    updateAyaEditionFieldLabel();
    loadTafsirForShown();
}

export function hasAyaEditionChoice() {
    return !!ayaEditionChoice;
}

// every fresh tap on a new ayah starts from the aya text alone -- any
// tafsir/translation shown before is a deliberate per-view choice, not
// something that should silently carry over
export function resetAyaEditionChoice() {
    ayaEditionChoice = "";
    updateAyaEditionFieldLabel();
}

let tafsirInFlight = 0;

export async function loadTafsirForShown() {
    const shown = ayaProvider();
    if (!shown || !ayaEditionChoice) return;
    const { sura, aya } = shown;
    const edition = ayaEditionChoice;
    const seq = ++tafsirRequestSeq;

    const section   = document.getElementById("aya-tafsir-section");
    const contentEl = document.getElementById("tafsir-content");
    morph(() => {
        section.hidden = false;
        contentEl.textContent = t("tafsir.loading");
        contentEl.classList.add("tafsir-loading");
    });

    // one bar for however many lookups are in flight (a superseded one still finishes)
    ++tafsirInFlight;
    startActivity("tafsir-load", t("tafsir.loading"));
    let result;
    try { result = await fetchTafsirFor(sura, aya, edition); }
    finally { if (--tafsirInFlight === 0) endActivity("tafsir-load"); }
    // the user may have navigated to a different ayah, switched back to
    // "aya only", or picked another edition while this was in flight --
    // drop a response that no longer matches the request
    if (seq !== tafsirRequestSeq) return;

    morph(() => {
        contentEl.classList.remove("tafsir-loading");
        if (result.denied) {
            contentEl.textContent = t("tafsir.error.consentDenied");
            // do not ask again on every following aya: the Tafsir button
            // goes back to "off" and asks once more when pressed again
            ayaEditionChoice = "";
            updateAyaEditionFieldLabel();
        } else if (result.error) {
            contentEl.textContent = result.error;
        } else {
            contentEl.textContent = result.text || t("tafsir.empty");
        }
    });
}

// ---------- edition picker panel (categorized by language + recents) ----------

let editionPickerContext = null; // "settings" | "aya" -- which field opened it

function isCurrentPickerSelection(slug) {
    return editionPickerContext === "aya" ? ayaEditionChoice === slug : tafsirState.edition === slug;
}

export function makeEditionSectionHeader(text) {
    const h = document.createElement("div");
    h.className = "edition-section-header";
    h.textContent = text;
    return h;
}

function makeEditionItem(ed, { showLang = false } = {}) {
    const active = isCurrentPickerSelection(ed.slug);
    const item = document.createElement("button");
    item.type = "button";
    item.className = "edition-item" + (active ? " active" : "");
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", String(active));

    const nameEl = document.createElement("span");
    nameEl.className = "edition-item-name";
    nameEl.textContent = ed.name;
    item.appendChild(nameEl);

    if (showLang && ed.lang) {
        const langEl = document.createElement("span");
        langEl.className = "edition-item-lang";
        langEl.textContent = capitalizeLang(ed.lang);
        item.appendChild(langEl);
    }

    // A small label marks books that work without a connection, so a recently
    // used book can be told apart whether or not it is downloaded.
    if (downloadedChecker?.(ed.slug)) {
        const badge = document.createElement("span");
        badge.className = "edition-item-badge";
        badge.textContent = t("tafsir.books.badge");
        item.appendChild(badge);
    }

    item.addEventListener("click", () => selectEditionFromPicker(ed.slug));
    return item;
}

export function editionMatchesFilter(ed, q) {
    if (!q) return true;
    return `${ed.name} ${ed.lang}`.toLowerCase().includes(q);
}

export function groupEditionsByLanguage(editions) {
    const groups = new Map();
    for (const ed of editions) {
        const lang = ed.lang || "";
        if (!groups.has(lang)) groups.set(lang, []);
        groups.get(lang).push(ed);
    }
    const keys = [...groups.keys()].sort((a, b) => {
        if (a === "arabic") return -1;
        if (b === "arabic") return 1;
        return a.localeCompare(b);
    });
    return keys.map(lang => ({ lang, editions: groups.get(lang) }));
}

export function renderEditionPickerList(filterText) {
    const container = document.getElementById("edition-picker-list");
    container.innerHTML = "";

    if (!tafsirEditionsList) {
        const status = document.createElement("p");
        status.className = "edition-picker-status";
        status.textContent = t("tafsir.editionsLoading");
        container.appendChild(status);
        ensureTafsirEditionsLoaded().then(() => {
            // only re-render if the picker is still open
            if (!document.getElementById("panel-edition-picker").hidden) {
                renderEditionPickerList(document.getElementById("edition-filter").value);
            }
        });
        return;
    }

    if (!tafsirEditionsList.length) {
        const status = document.createElement("p");
        status.className = "edition-picker-status";
        status.textContent = t("tafsir.editionsFailed");
        container.appendChild(status);
        return;
    }

    const q = (filterText || "").trim().toLowerCase();
    let anyShown = false;

    if (!q) {
        const recents = loadRecentEditions()
            .map(findEdition)
            .filter(Boolean);
        if (recents.length) {
            container.appendChild(makeEditionSectionHeader(t("tafsir.recentlyUsed")));
            for (const ed of recents) container.appendChild(makeEditionItem(ed, { showLang: true }));
            anyShown = true;
        }
        // Downloaded books come next, except those already listed as recent.
        if (downloadedChecker) {
            const shownAbove = new Set(recents.map(ed => ed.slug));
            const downloaded = tafsirEditionsList.filter(ed => !shownAbove.has(ed.slug) && downloadedChecker(ed.slug));
            if (downloaded.length) {
                container.appendChild(makeEditionSectionHeader(t("tafsir.books.downloaded")));
                for (const ed of downloaded) container.appendChild(makeEditionItem(ed, { showLang: true }));
                anyShown = true;
            }
        }
    }

    const filtered = tafsirEditionsList.filter(ed => editionMatchesFilter(ed, q));
    for (const { lang, editions } of groupEditionsByLanguage(filtered)) {
        container.appendChild(makeEditionSectionHeader(capitalizeLang(lang)));
        for (const ed of editions) container.appendChild(makeEditionItem(ed));
        anyShown = true;
    }

    if (!anyShown) {
        const status = document.createElement("p");
        status.className = "edition-picker-status";
        status.textContent = t("tafsir.noResults");
        container.appendChild(status);
    }
}

export function openEditionPicker(context) {
    editionPickerContext = context;
    const filterInput = document.getElementById("edition-filter");
    filterInput.value = "";
    renderEditionPickerList("");
    openPanel("panel-edition-picker");
    requestAnimationFrame(() => filterInput.focus());
}

async function selectEditionFromPicker(slug) {
    rememberEditionUse(slug);

    if (editionPickerContext === "settings") {
        tafsirState.edition = slug;
        storage.setItem(tafsirEditionStorageKey(), tafsirState.edition);
        updateSettingsEditionFieldLabel();
    } else {
        ayaEditionChoice = slug;
        updateAyaEditionFieldLabel();
        if (ayaEditionChoice) {
            tafsirState.edition = ayaEditionChoice;
            storage.setItem(tafsirEditionStorageKey(), tafsirState.edition);
            updateSettingsEditionFieldLabel();
            // Awaited on purpose: fetchTafsirFor() may need to show the
            // consent dialog, and does so *synchronously* up to its own
            // first await (a Promise executor runs immediately, before
            // anything suspends) -- so without this await, goBackInOverlay()
            // below would run a moment after the consent dialog has
            // already pushed its own history entry on top of this
            // picker's, and pop *that* instead of leaving the picker:
            // the dialog would flash open and immediately get dismissed.
            // Waiting here means we only navigate back once any consent
            // interaction (and its own push/pop) has fully settled.
            await loadTafsirForShown();
        } else {
            document.getElementById("aya-tafsir-section").hidden = true;
        }
    }

    // Returning from the picker after a selection is conceptually "go
    // back to wherever this was opened from", same as tapping the
    // picker's own back chevron below -- routing both through
    // goBackInOverlay() (rather than openPanel(editionPickerReturnPanel()))
    // keeps a subsequent hardware/browser back press from disagreeing
    // with what just happened here (it would otherwise re-open the
    // picker instead of, say, closing the aya panel).
    goBackInOverlay();
}

export function populateTafsirServerSelect() {
    const servers = allTafsirServers();
    const sel = document.getElementById("tafsir-server-select");
    sel.innerHTML = "";
    for (const key of Object.keys(servers)) {
        const opt = document.createElement("option");
        opt.value = key;
        opt.textContent = servers[key].name;
        sel.appendChild(opt);
    }
    sel.value = tafsirState.server;
    document.getElementById("tafsir-remove-server-group").hidden = !servers[tafsirState.server]?.custom;
}

// ---------- wiring ----------

export function bindTafsirUI() {
    document.getElementById("tafsir-server-select").addEventListener("change", e => {
        tafsirState.server = e.target.value;
        storage.setItem(tafsirServerStorageKey(), tafsirState.server);
        document.getElementById("tafsir-remove-server-group").hidden =
            !allTafsirServers()[tafsirState.server]?.custom;
        loadTafsirForShown();
    });

    // Both edition "fields" are buttons that open the shared, categorized
    // picker panel rather than a native <select> dropdown.
    document.getElementById("tafsir-edition-select").addEventListener("click", () => openEditionPicker("settings"));
    document.getElementById("aya-tafsir-edition").addEventListener("click", () => openEditionPicker("aya"));

    document.getElementById("btn-edition-picker-back").addEventListener("click", goBackInOverlay);

    document.getElementById("edition-filter").addEventListener("input", e => {
        renderEditionPickerList(e.target.value);
    });

    const tafsirAddServerForm  = document.getElementById("tafsir-add-server-form");
    const tafsirServerNameInput = document.getElementById("tafsir-server-name");
    const tafsirServerUrlInput  = document.getElementById("tafsir-server-url");

    document.getElementById("btn-tafsir-add-server").addEventListener("click", () => {
        tafsirAddServerForm.hidden = !tafsirAddServerForm.hidden;
        if (!tafsirAddServerForm.hidden) tafsirServerUrlInput.focus();
    });

    function closeTafsirAddServerForm() {
        tafsirAddServerForm.hidden = true;
        tafsirServerNameInput.value = "";
        tafsirServerUrlInput.value = "";
    }

    document.getElementById("btn-tafsir-server-cancel").addEventListener("click", closeTafsirAddServerForm);

    document.getElementById("btn-tafsir-server-save").addEventListener("click", () => {
        const url = tafsirServerUrlInput.value.trim().replace(/\/+$/, "");
        if (!/^https?:\/\/.+/i.test(url)) {
            tafsirServerUrlInput.focus();
            return;
        }

        let hostname = url;
        try { hostname = new URL(url).hostname; } catch (e) {}
        const name = tafsirServerNameInput.value.trim() || hostname;

        const list = loadCustomTafsirServers();
        const id = `custom:${url}`;
        if (!list.some(s => s.id === id)) {
            list.push({ id, name, base: url });
            saveCustomTafsirServers(list);
        }

        tafsirState.server = id;
        storage.setItem(tafsirServerStorageKey(), tafsirState.server);
        populateTafsirServerSelect();
        closeTafsirAddServerForm();
        loadTafsirForShown();
    });

    document.getElementById("btn-tafsir-remove-server").addEventListener("click", () => {
        const list = loadCustomTafsirServers().filter(s => s.id !== tafsirState.server);
        saveCustomTafsirServers(list);
        tafsirState.server = Object.keys(TAFSIR_SERVERS)[0];
        storage.setItem(tafsirServerStorageKey(), tafsirState.server);
        populateTafsirServerSelect();
        loadTafsirForShown();
    });

    document.getElementById("btn-aya-tafsir").addEventListener("click", toggleAyaTafsir);
}
