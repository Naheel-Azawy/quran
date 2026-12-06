import { storage } from "../lib/native-bridge.js";
import { pushOverlayState, popOverlayState } from "./panels.js";
import { t } from "./strings.js";
const PANEL_TRANSITION_MS = 180; // must match .overlay-panel's transition duration in style.css

// Granted-for-this-session decisions (cleared on reload); persisted
// ("remember") decisions live in storage instead (SharedPreferences on
// Android, localStorage on the web). Keyed by "<kind>:<id>" so audio and
// tafsir servers never collide even if they happened to share an id string.
const sessionServerConsent = new Set();

function consentStorageKey(kind, id) {
    return `quran-consent-${kind}-${id}`;
}

let consentBackdrop, consentPanel, consentMessageEl, consentServerEl, consentUrlEl;
let consentResolve = null;

function consentMessageFor(kind) {
    return kind === "audio" ? t("consent.message.audio") : t("consent.message.tafsir");
}

// The three answer buttons carry data-i18n labels; a caller-supplied label
// overrides one for a single showing, and the default is restored next time.
// `remember: null` hides the third button (plain yes/no questions).
function applyButtonLabels(opts) {
    const set = (id, key, custom) => {
        const el = document.getElementById(id);
        el.textContent = custom ?? t(key);
        return el;
    };
    set("consent-btn-no", "consent.no", opts.no);
    set("consent-btn-yes", "consent.yes", opts.yes);
    set("consent-btn-remember", "consent.remember", opts.remember ?? undefined).hidden = opts.remember === null;
}

// Shows the consent dialog and resolves with "yes" | "remember" | "no".
// Deliberately independent of panels.js's openPanel()/closeAllPanels(): it
// must be able to float above whatever overlay panel (audio, aya,
// tafsir...) is already open, rather than closing it. It still pushes
// its own history snapshot via panels.js's shared push/pop helpers,
// though, so a hardware/browser back press dismisses this before doing
// anything else, same as a panel -- see panels.js's back-button section
// for the full design.
//
// Dialogs are queued: two requests that need an answer at the same time
// (several ayahs loading in parallel) are asked one after the other.
let dialogChain = Promise.resolve();
function showConsentDialog(kind, label, url, opts = {}) {
    const run = () => showConsentDialogNow(kind, label, url, opts);
    const result = dialogChain.then(run);
    dialogChain = result.catch(() => {});
    return result;
}

function showConsentDialogNow(kind, label, url, opts) {
    return new Promise(resolve => {
        consentResolve = resolve;
        consentMessageEl.textContent = opts.message ?? consentMessageFor(kind);
        consentServerEl.textContent  = label;
        consentUrlEl.textContent     = url;
        consentServerEl.hidden = !label;
        consentUrlEl.hidden = !url;
        applyButtonLabels(opts);

        consentBackdrop.hidden = false;
        consentPanel.hidden = false;
        void consentPanel.offsetWidth;
        requestAnimationFrame(() => {
            consentBackdrop.classList.add("open");
            consentPanel.classList.add("open");
        });
        document.getElementById("consent-btn-no").focus();

        pushOverlayState();
    });
}

function hideConsentDialog(choice) {
    consentBackdrop.classList.remove("open");
    consentPanel.classList.remove("open");
    setTimeout(() => {
        // A queued dialog may already have taken over the panel.
        if (consentResolve !== null) return;
        consentBackdrop.hidden = true;
        consentPanel.hidden = true;
    }, PANEL_TRANSITION_MS);
    popOverlayState();
    const resolve = consentResolve;
    consentResolve = null;
    resolve?.(choice);
}

export function initConsentDialog() {
    consentBackdrop  = document.getElementById("consent-backdrop");
    consentPanel     = document.getElementById("panel-consent");
    consentMessageEl = document.getElementById("consent-message");
    consentServerEl  = document.getElementById("consent-server-name");
    consentUrlEl     = document.getElementById("consent-url");

    document.getElementById("consent-btn-no").addEventListener("click", () => hideConsentDialog("no"));
    document.getElementById("consent-btn-yes").addEventListener("click", () => hideConsentDialog("yes"));
    document.getElementById("consent-btn-remember").addEventListener("click", () => hideConsentDialog("remember"));
    consentBackdrop.addEventListener("click", () => hideConsentDialog("no"));
}

// Based on the pending promise rather than the panel's [hidden] flag: the
// panel stays un-hidden for the length of its close fade, which would make
// a dialog that was just answered look still open to history snapshots.
export function isConsentDialogOpen() {
    return consentResolve !== null;
}

export function dismissConsentDialog() {
    hideConsentDialog("no");
}

// Checks (and if needed, asks for) permission to contact a given
// external server. Resolves instantly if already granted this session or
// remembered from a previous one.
export async function ensureServerConsent(kind, id, label, url) {
    if (storage.getItem(consentStorageKey(kind, id)) === "granted") return true;

    const sessionKey = `${kind}:${id}`;
    if (sessionServerConsent.has(sessionKey)) return true;

    const choice = await showConsentDialog(kind, label, url);
    if (choice === "remember") {
        storage.setItem(consentStorageKey(kind, id), "granted");
        sessionServerConsent.add(sessionKey);
        return true;
    }
    if (choice === "yes") {
        sessionServerConsent.add(sessionKey);
        return true;
    }
    return false;
}

// Whether the user already approved this server (remembered or this session),
// without asking.
export function hasServerConsent(kind, id) {
    return storage.getItem(consentStorageKey(kind, id)) === "granted"
        || sessionServerConsent.has(`${kind}:${id}`);
}

// Records approval obtained some other way (e.g. by accepting a suggested
// replacement server), for this session or, when `remember`, permanently.
export function grantServerConsent(kind, id, remember) {
    sessionServerConsent.add(`${kind}:${id}`);
    if (remember) storage.setItem(consentStorageKey(kind, id), "granted");
}

// A general question in the same dialog. `opts` = { message, label, url,
// no, yes, remember } (button labels optional, remember: null hides that
// button). Resolves with "yes" | "remember" | "no".
export function askChoice(kind, opts) {
    return showConsentDialog(kind, opts.label ?? "", opts.url ?? "", opts);
}
