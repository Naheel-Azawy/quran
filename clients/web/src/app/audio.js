import { suraNames, stepAya, pageOfSuraAya, firstAyaOfPage } from "../engine/quran-index.js";
import { toArabicDigits } from "../lib/text-utils.js";
import { ensureServerConsent } from "./consent.js";
import { storage, getAndroidBridge, nativeFilePath } from "../lib/native-bridge.js";
import { getPlan, peekLocalPlan, ayaAtMs, startSeconds, endSeconds, mp3Of } from "./audio-sura.js";
import { createAudioSlot } from "./audio-slot.js";
import { t } from "./strings.js";
import { analyzeSilence, silenceInfo } from "./silence.js";
import { closeAllPanels } from "./panels.js";
import { ayaRef } from "../engine/render.js";
import { startActivity, endActivity } from "./activity.js";

// Two audio sources with different shapes:
//  - everyayah: one small file per ayah (kind "aya"); the player advances by
//    loading the next file and crossfading into it.
//  - mp3quran: one file per sura plus a list of where each ayah starts and
//    ends (kind "sura"); the player seeks inside the file and follows its
//    position (see the sura-mode section below). Reader ids are mp3quran
//    reciter codes, restricted to Hafs murattal recordings of the whole
//    Quran that have ayah timings.
// Both lists cover the same voices, so switching sources only changes where
// they come from. Names are looked up via t() (see strings.js's "reciter.*"
// keys) so they follow the UI language.
export const SERVERS = {
    mp3quran: {
        kind: "sura",
        name: "mp3quran.net",
        origin: "https://api.mp3quran.net",
        defaultReader: "ahmad-ajmi/r1",
        readers: [
            { id: "ahmad-ajmi/r1",              name: t("reciter.ajamy") },
            { id: "mishary-alafasy/r1",         name: t("reciter.alafasy") },
            { id: "abdulbasit-abdulsamad/r3",   name: t("reciter.abdulbasitmurattal") },
            { id: "abdulrahman-sudais/r1",      name: t("reciter.abdurrahmaansudais") },
            { id: "mahmoud-husary/r1",          name: t("reciter.husary") },
            { id: "muhammad-minshawi/r1",       name: t("reciter.minshawi") },
            { id: "ali-hudhaifi/r1",            name: t("reciter.hudhaify") },
            { id: "abubakr-shatri/r1",          name: t("reciter.shaatree") },
            { id: "maher-muaiqly/r1",           name: t("reciter.mahermuaiqly") },
        ],
    },
    everyayah: {
        kind: "aya",
        name: "everyayah.com",
        defaultReader: "Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net",
        // subfolder names as listed in everyayah.com's own readers.js,
        // picking each reciter's 128kbps folder where available.
        readers: [
            { id: "Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net", name: t("reciter.ajamy") },
            { id: "Alafasy_128kbps",                               name: t("reciter.alafasy") },
            { id: "Abdul_Basit_Murattal_64kbps",                   name: t("reciter.abdulbasitmurattal") },
            { id: "Abdurrahmaan_As-Sudais_64kbps",                 name: t("reciter.abdurrahmaansudais") },
            { id: "Husary_128kbps",                                name: t("reciter.husary") },
            { id: "Minshawy_Murattal_128kbps",                     name: t("reciter.minshawi") },
            { id: "Hudhaify_128kbps",                              name: t("reciter.hudhaify") },
            { id: "Abu_Bakr_Ash-Shaatree_128kbps",                 name: t("reciter.shaatree") },
            { id: "MaherAlMuaiqly128kbps",                         name: t("reciter.mahermuaiqly") },
        ],
        buildUrl(readerId, sura, aya) {
            const s = String(sura + 1).padStart(3, "0");
            const a = String(aya  + 1).padStart(3, "0");
            return `https://everyayah.com/data/${readerId}/${s}${a}.mp3`;
        },
    },
};

function readerStorageKey(server) {
    return `quran-reader-${server}`;
}

// Auto-advance no longer jumps straight from one ayah's 'ended' to the
// next .play() -- that has a hard, audible seam. Instead two audio slots
// are kept: one "active" (playing/paused, whatever the user hears) and
// one "standby" pre-loaded with the upcoming ayah. As the active one
// nears its end, both are played simultaneously for CROSSFADE_SEC while
// their volumes ramp in opposite directions, then the standby becomes
// active. Manual jumps (prev/next, tapping an aya, switching reader) are
// hard cuts on purpose -- they're the user explicitly asking for a
// different place, not a continuation.
//
// Each slot is created via createAudioSlot() (see audio-slot.js), which
// is either a plain <audio> element or, under Android, a proxy backed by
// a real native MediaPlayer -- everything below is unaware of which.
const CROSSFADE_SEC = .3;

// Silence skipping (see silence.js): with auto-advance the crossfade starts
// this long after the last audible sound instead of at the end of the file.
const SILENCE_TAIL_SEC = .15;
let advanceTimer = null;

const slots = [createAudioSlot(), createAudioSlot()];
let activeIdx      = 0;
let crossfading    = false;
let crossfadeTimer = null;
let queuedNext     = null; // {sura, aya} pre-loaded into the standby slot

const activeAudio = () => slots[activeIdx];
const otherAudio  = () => slots[1 - activeIdx];

const bridge = getAndroidBridge();

const savedServer = storage.getItem("quran-server");
const initServer = savedServer in SERVERS ? savedServer : "mp3quran";

function validReader(server, id) {
    const info = SERVERS[server];
    return info.readers.some(r => r.id === id) ? id : info.defaultReader;
}

export const audioState = {
    server:      initServer,
    reader:      validReader(initServer, storage.getItem(readerStorageKey(initServer))),
    autoAdvance: storage.getItem("quran-autoadvance") !== undefined
        ? storage.getItem("quran-autoadvance") === "true" : true,
    skipSilence: storage.getItem("quran-skipsilence") !== undefined
        ? storage.getItem("quran-skipsilence") === "true" : true,
    sura: null,
    aya:  null,
};

const isSuraMode = () => SERVERS[audioState.server].kind === "sura";

function audioUrl(sura, aya) {
    return SERVERS[audioState.server].buildUrl(audioState.reader, sura, aya);
}

// Starts analysing an aya's file in the background when it will be needed.
function analyzeIfWanted(url) {
    if (isSuraMode()) return; // the timings already say where each ayah ends
    if (audioState.autoAdvance && audioState.skipSilence) analyzeSilence(url);
}

// When, in seconds, a slot's audio should hand over to the next aya: the end
// of the file, or shortly after its last sound when that is known and clearly
// earlier.
function advanceTime(slot) {
    const d = slot.duration;
    if (!audioState.skipSilence) return d;
    const info = silenceInfo(slot.src);
    // distrust an analysis that disagrees with the player about the length
    if (!info || !isFinite(d) || Math.abs(info.duration - d) > 1) return d;
    const end = info.soundEnd + SILENCE_TAIL_SEC;
    return (end >= .5 && end < d) ? end : d;
}

// Called on every timeupdate (a few times a second) of the playing slot.
// Starts the crossfade when it is due, or sets a precise timer when it is
// due before the next timeupdate.
function scheduleAdvance(slot) {
    clearTimeout(advanceTimer);
    advanceTimer = null;
    const wait = advanceTime(slot) - CROSSFADE_SEC - slot.currentTime;
    if (wait <= 0) { beginCrossfade(); return; }
    if (wait < .6) {
        advanceTimer = setTimeout(() => {
            advanceTimer = null;
            if (slot === activeAudio() && !slot.paused && !crossfading &&
                audioState.autoAdvance && audioState.sura != null) beginCrossfade();
        }, wait * 1000);
    }
}

// The ViewPager instance, wired in once app.js creates it.
let vp = null;
export function setViewPager(pager) { vp = pager; }

// Whether page-navigation should auto-follow the playing ayah. True right
// after any explicit jump (play button, prev/next-aya, "play from here")
// and whenever the user is already on (or returns to) the page containing
// it; false the moment the user navigates elsewhere on their own while
// audio keeps advancing in the background.
let followPlayback = true;
export function getFollowPlayback() { return followPlayback; }
export function setFollowPlayback(v) { followPlayback = v; }

// Set just before *our own* vp.goto() calls, so app.js's onChange handler
// (which also fires for user-driven navigation) can tell the two apart
// and only reconsider followPlayback for real user moves. consumeProgrammaticNav()
// reads and resets it in one step.
let programmaticNav = false;
export function consumeProgrammaticNav() {
    if (!programmaticNav) return false;
    programmaticNav = false;
    return true;
}

function output() {
    return document.getElementById("output");
}

// Reflects visits to the currently-playing aya's <span class="aya">, if
// it's part of the currently rendered page(s). Unlike .blink (a one-shot
// animation), this has to survive page re-renders, so it's reapplied any
// time the pager redraws rather than set once.
export function applyPlayingHighlight() {
    for (const el of output().querySelectorAll(".aya.playing")) {
        el.classList.remove("playing");
    }
    if (audioState.sura == null) return;
    // an aya running over several lines is one fragment per line
    for (const el of output().querySelectorAll(
        `.aya[data-sura="${audioState.sura}"][data-aya="${audioState.aya}"]`)) {
        el.classList.add("playing");
    }
}

export function updateAudioUI() {
    // .paused is the actual source of truth; a separately-tracked boolean
    // can drift out of sync if a play/pause event from a slot that's
    // since stopped being "active" arrives late
    const playing = audioState.sura != null && !activeAudio().paused;

    const nowPlayingLabel = audioState.sura != null
        ? `${suraNames[audioState.sura]} ${toArabicDigits(audioState.aya + 1)}`
        : t("audio.nowPlaying.idle");
    const playLabel = playing ? t("audio.action.pause") : t("audio.action.play");

    const menuPlayBtn = document.getElementById("btn-menu-audio-playpause");
    menuPlayBtn.classList.toggle("is-playing", playing);
    menuPlayBtn.setAttribute("aria-label", playLabel);
    menuPlayBtn.title = playLabel;

    // The menu's listen strip: names the playing aya, or offers to start
    // from the page being read when nothing is loaded.
    const menuLabel = document.getElementById("btn-menu-audio-label");
    if (audioState.sura != null) menuLabel.replaceChildren(ayaRef(suraNames[audioState.sura], audioState.aya));
    else                         menuLabel.textContent = t("audio.playFromPage");

    document.getElementById("btn-menu-audio-stop").disabled = audioState.sura == null;
    document.getElementById("btn-menu").classList.toggle("audio-active", playing);

    updateMiniPlayer(playing, nowPlayingLabel);
    // On phones the pill is not permanent (it would cover page text): it
    // shows briefly whenever playback starts, pauses or stops.
    if (playing !== lastPlaying) peekMiniPlayer();
    lastPlaying = playing;

    // Keeps Android's notification/lock-screen surface (a real
    // media-style notification, not anything drawn in the WebView) in
    // sync with what's actually playing.
    if (bridge) {
        bridge.audioSetNowPlaying(audioState.sura != null ? nowPlayingLabel : "", playing);
    }
}

// The small control pill on the main view. Present while a playback
// session exists (playing or paused), gone once stopped. Its label (the
// playing sura/aya, tap to jump there) only shows while that aya is off
// screen; when it's already in view the highlighted aya says it all and
// the pill shrinks to just its two buttons. Also called by app.js on
// every page change, since "off screen" depends on the visible page.
let lastPlaying = false;
let peekTimer = null;

export function peekMiniPlayer() {
    const mini = document.getElementById("mini-player");
    if (!mini) return;
    mini.classList.add("peek");
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => mini.classList.remove("peek"), 3500);
}

export function updateMiniPlayer(playing, label) {
    const mini = document.getElementById("mini-player");
    if (!mini) return;
    const active = audioState.sura != null;
    mini.hidden = !active;
    if (!active) return;

    if (playing === undefined) playing = !activeAudio().paused;
    if (label === undefined) {
        label = `${suraNames[audioState.sura]} ${toArabicDigits(audioState.aya + 1)}`;
    }

    const playBtn = document.getElementById("btn-mini-playpause");
    const playLabel = playing ? t("audio.action.pause") : t("audio.action.play");
    playBtn.classList.toggle("is-playing", playing);
    playBtn.setAttribute("aria-label", playLabel);
    playBtn.title = playLabel;

    // icon button; the aya's name is its tooltip / accessible name
    const labelBtn = document.getElementById("btn-mini-label");
    labelBtn.title = label;
    labelBtn.setAttribute("aria-label", `${t("audio.mini.jump")}: ${label}`);

    const away = !!vp && !vp.isVisible(pageOfSuraAya(audioState.sura, audioState.aya));
    mini.classList.toggle("away", away);
}

export function gotoPlayingAya(opts = {}) {
    const force = !!opts.force;
    const targetPage = pageOfSuraAya(audioState.sura, audioState.aya);

    if (vp.isVisible(targetPage)) {
        // already here -- (re)join auto-following
        followPlayback = true;
        applyPlayingHighlight();
        return;
    }
    if (!force && !followPlayback) {
        // the user wandered off to browse elsewhere; don't drag them back
        // just because playback moved to a different page
        return;
    }

    followPlayback = true;
    programmaticNav = true;
    vp.goto(targetPage);
    // the target page's markup may still be mid-transition; give it a
    // moment before looking for the .aya element, mirroring blinkAya's
    // own use of this delay
    setTimeout(applyPlayingHighlight, vp.transitionSpeed + 50);
}

// Pre-buffers the ayah after the current one into the standby slot so
// it's ready to play the instant a crossfade needs it. Harmless to call
// even when autoAdvance is off -- it also makes the manual next-aya
// button feel instant.
function preloadNext() {
    queuedNext = null;
    if (audioState.sura == null || isSuraMode()) return;
    const loc = stepAya(audioState.sura, audioState.aya, 1);
    if (!loc) return;
    queuedNext = loc;
    analyzeIfWanted(audioUrl(loc.sura, loc.aya));
    const standby = otherAudio();
    standby.pause();
    standby.currentTime = 0;
    standby.volume = 1;
    standby.src = audioUrl(loc.sura, loc.aya);
}

function cancelCrossfade() {
    clearTimeout(advanceTimer);
    advanceTimer = null;
    clearTimeout(crossfadeTimer);
    crossfadeTimer = null;
    crossfading = false;
    slots.forEach(a => { a.volume = 1; });
}

function beginCrossfade() {
    if (crossfading) return;
    if (!queuedNext) {
        // standby wasn't ready in time (e.g. slow network) -- try a
        // late, unbuffered load rather than dropping the crossfade
        // entirely; if there's no next ayah at all, let 'ended' handle it
        queuedNext = stepAya(audioState.sura, audioState.aya, 1);
        if (queuedNext) otherAudio().src = audioUrl(queuedNext.sura, queuedNext.aya);
    }
    if (!queuedNext) return;

    const from = activeAudio();
    const to   = otherAudio();
    const loc  = queuedNext;

    crossfading = true;
    to.currentTime = 0;
    to.volume = 0;
    to.play().catch(() => {});

    const remaining = from.duration - from.currentTime;
    const durationMs = Math.max(50, Math.min(CROSSFADE_SEC, isFinite(remaining) ? remaining : CROSSFADE_SEC) * 1000);
    const startVol   = from.volume;
    const startTime  = performance.now();

    const tick = () => {
        const now = performance.now();
        const t = Math.max(0, Math.min(1, (now - startTime) / durationMs));
        from.volume = startVol * (1 - t);
        to.volume   = t;
        if (t < 1) {
            crossfadeTimer = setTimeout(tick, 16);
        } else {
            crossfadeTimer = null;
            crossfading  = false;
            from.pause();
            from.currentTime = 0;
            from.volume = 1;

            activeIdx = 1 - activeIdx;
            audioState.sura = loc.sura;
            audioState.aya  = loc.aya;
            queuedNext = null;

            gotoPlayingAya();
            updateAudioUI();
            preloadNext();
        }
    };
    crossfadeTimer = setTimeout(tick, 16);
}

// Returns the origin of the currently-selected audio server, used only to
// show the user what they'd be connecting to.
function audioServerBaseUrl(serverKey) {
    const info = SERVERS[serverKey];
    if (info.origin) return info.origin;
    try {
        return new URL(info.buildUrl(info.defaultReader, 0, 0)).origin;
    } catch (e) {
        return info.name;
    }
}

export function ensureAudioConsent() {
    const info = SERVERS[audioState.server];
    return ensureServerConsent("audio", audioState.server, info.name, audioServerBaseUrl(audioState.server));
}

// Resolves true once playback was started, false if the user declined
// the server-consent prompt.
export async function playAya(sura, aya) {
    // sura mode asks for permission itself, and only when it has to connect
    if (isSuraMode()) return playSuraAya(sura, aya);
    const allowed = await ensureAudioConsent();
    if (!allowed) return false;

    ++playToken;
    endSuraSession();
    loadingStart();
    cancelCrossfade();
    const active  = activeAudio();
    const standby = otherAudio();
    standby.pause();
    standby.currentTime = 0;
    standby.volume = 1;

    audioState.sura = sura;
    audioState.aya  = aya;
    active.volume = 1;
    active.src = audioUrl(sura, aya);
    analyzeIfWanted(audioUrl(sura, aya));
    active.play().catch(e => console.warn("Audio playback blocked:", e));

    gotoPlayingAya({ force: true });
    updateAudioUI();
    preloadNext();
    return true;
}

// ---------- sura mode (whole-sura files with ayah timings) ----------
//
// One file holds the sura. Choosing an ayah seeks to its start; a timer
// reads the position about 20 times a second and moves the highlight when
// the recitation reaches the next ayah. With auto-advance off the player
// stops where the chosen ayah ends. When the file ends, the next sura's
// file is loaded (a cut, not a crossfade). The downloaded copy is used
// when there is one.

let suraSession = null;   // { code, sura, plan, src } while a sura file is loaded
let suraPoll    = null;
let playToken   = 0;      // bumped by every new request; a late plan load checks it
let prefetched  = "";

const toastEl = () => document.getElementById("audio-toast");
let toastTimer = null;
function showAudioError(message) {
    const el = toastEl();
    if (!el) { console.warn(message); return; }
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 6000);
}

// Bar at the top of the screen from the moment a recitation is requested
// until sound actually starts (or it fails or is stopped).
function loadingStart() { startActivity("audio-load", t("audio.loading")); }
function loadingEnd()   { endActivity("audio-load"); }

function endSuraSession() {
    clearInterval(suraPoll);
    suraPoll = null;
    suraSession = null;
}

function suraTick() {
    const s = suraSession;
    if (!s || audioState.sura == null) { endSuraSession(); return; }
    const slot = activeAudio();
    if (slot.paused) return;
    const ms = slot.currentTime * 1000;
    if (!audioState.autoAdvance) {
        if (ms >= endSeconds(s.plan, audioState.aya) * 1000) stopAudio();
        return;
    }
    const aya = ayaAtMs(s.plan, ms);
    if (aya !== audioState.aya) {
        audioState.aya = aya;
        applyPlayingHighlight();
        gotoPlayingAya();
        updateAudioUI();
    }
    // warm the next sura's plan so the cut between suras waits only for the file
    // (not from a downloaded copy: that would connect without being asked)
    if (aya === s.plan.starts.length - 1 && s.sura < 113 && !s.plan.local) {
        const key = `${s.code}#${s.sura + 1}`;
        if (prefetched !== key) { prefetched = key; getPlan(s.code, s.sura + 1).catch(() => {}); }
    }
}

function planErrorText(e) {
    const kind = e && e.userMessage;
    if (kind === "timings") return `${t("audio.error.timings")} (${e.detail})`;
    if (kind === "response" || kind === "reciter") return t("audio.error.response");
    return t("audio.error.network");
}

async function playSuraAya(sura, aya) {
    const token = ++playToken;
    const code = audioState.reader;
    let plan;
    loadingStart();
    try {
        // a downloaded sura needs no connection, so no permission either
        plan = await peekLocalPlan(code, sura);
        if (!plan) {
            if (!await ensureAudioConsent()) {
                if (token === playToken) loadingEnd();
                return false;
            }
            if (token !== playToken) return false;
            plan = await getPlan(code, sura);
        }
    } catch (e) {
        if (token === playToken) { loadingEnd(); showAudioError(planErrorText(e)); }
        return false;
    }
    if (token !== playToken) return false;   // superseded while loading

    cancelCrossfade();
    const slot = activeAudio();
    const standby = otherAudio();
    standby.pause();
    standby.removeAttribute("src");

    const src = plan.local ? nativeFilePath(mp3Of(code, sura)) : plan.url;
    const same = suraSession && suraSession.src === src && suraSession.code === code;
    suraSession = { code, sura, plan, src };
    queuedNext = null;
    audioState.sura = sura;
    audioState.aya  = aya;
    slot.volume = 1;
    if (!same) slot.src = src;
    slot.currentTime = startSeconds(plan, aya);
    slot.play().catch(e => console.warn("Audio playback blocked:", e));
    if (!suraPoll) suraPoll = setInterval(suraTick, 50);

    gotoPlayingAya({ force: true });
    updateAudioUI();
    return true;
}

export function stopAudio() {
    loadingEnd();
    ++playToken;
    endSuraSession();
    cancelCrossfade();
    for (const a of slots) {
        a.pause();
        a.removeAttribute("src");
        a.load();
    }
    queuedNext = null;
    audioState.sura = null;
    audioState.aya  = null;
    applyPlayingHighlight();
    updateAudioUI();
}

export function togglePlayPause() {
    if (audioState.sura == null) {
        // nothing picked yet -- start from the first aya on the page being
        // read (not the start of its sura, which could be far away)
        const { sura, aya } = firstAyaOfPage(globalThis.page);
        return playAya(sura, aya);
    }
    const a = activeAudio();
    if (a.paused) {
        a.play().catch(() => {});
        if (crossfading) otherAudio().play().catch(() => {});
    } else {
        a.pause();
        if (crossfading) otherAudio().pause();
    }
}

export function shiftAya(delta) {
    if (audioState.sura == null) return;
    const loc = stepAya(audioState.sura, audioState.aya, delta);
    if (!loc) return;
    playAya(loc.sura, loc.aya);
}

slots.forEach((audio, i) => {
    audio.addEventListener("play", () => {
        applyPlayingHighlight();
        updateAudioUI();
    });
    audio.addEventListener("playing", () => { if (i === activeIdx) loadingEnd(); });
    audio.addEventListener("pause", () => {
        if (i === activeIdx) loadingEnd();
        clearTimeout(advanceTimer);
        advanceTimer = null;
        applyPlayingHighlight();
        updateAudioUI();
    });
    audio.addEventListener("error", () => {
        if (!audio.src) return; // fires once from stopAudio()'s removeAttribute too
        console.warn("Audio error:", audio.error);
        if (i === activeIdx) loadingEnd();
        if (suraSession && i === activeIdx) showAudioError(t("audio.error.play"));
    });
    audio.addEventListener("timeupdate", () => {
        if (i !== activeIdx || crossfading || suraSession) return;
        if (!audioState.autoAdvance || audioState.sura == null) return;
        if (!isFinite(audio.duration)) return;
        scheduleAdvance(audio);
    });
    audio.addEventListener("ended", () => {
        // if a crossfade is/was in flight, it already handled (or is
        // about to handle) the advance -- this is a stale straggler
        if (i !== activeIdx || crossfading) return;
        if (!audioState.autoAdvance || audioState.sura == null) { stopAudio(); return; }
        // a sura file ending: continue with the first ayah of the next sura
        const loc = stepAya(audioState.sura, audioState.aya, 1);
        if (!loc) { stopAudio(); return; }
        // no crossfade happened (e.g. duration was unknown) -- fall back
        // to a hard cut rather than not advancing at all
        playAya(loc.sura, loc.aya);
    });
});

// Android's notification/lock-screen transport buttons (and audio-focus
// loss, e.g. a phone call coming in) are relayed here from native code
// rather than reimplementing play/pause/stop/next/prev logic twice --
// audio.js stays the single source of truth for what "play" etc. means.
if (bridge) {
    window.__nativeAudioControl = (cmd) => {
        switch (cmd) {
        case "playpause": togglePlayPause(); break;
        case "stop":      stopAudio();       break;
        case "next":      shiftAya(1);       break;
        case "prev":      shiftAya(-1);      break;
        }
    };
}

// ---------- settings UI ----------

export function populateServerSelect() {
    const sel = document.getElementById("server-select");
    sel.innerHTML = "";
    for (const key of Object.keys(SERVERS)) {
        const opt = document.createElement("option");
        opt.value = key;
        opt.textContent = SERVERS[key].name;
        sel.appendChild(opt);
    }
    sel.value = audioState.server;
}

export function populateReaderSelect() {
    const sel = document.getElementById("reader-select");
    sel.innerHTML = "";
    for (const { id, name } of SERVERS[audioState.server].readers) {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = name;
        sel.appendChild(opt);
    }
    sel.value = audioState.reader;
}

// restarts whatever's currently loaded/playing using the (now updated)
// audioState.server/reader -- used when either changes
async function reloadCurrentAudioSource() {
    if (audioState.sura == null) return;
    if (isSuraMode() || suraSession) {
        // either side is a sura file: start the ayah again from the new source
        const wasPlaying = !activeAudio().paused;
        await playAya(audioState.sura, audioState.aya);
        if (!wasPlaying) activeAudio().pause();
        return;
    }
    const allowed = await ensureAudioConsent();
    if (!allowed) return;
    cancelCrossfade();
    const a = activeAudio();
    const wasPlaying = !a.paused;
    a.src = audioUrl(audioState.sura, audioState.aya);
    analyzeIfWanted(audioUrl(audioState.sura, audioState.aya));
    if (wasPlaying) a.play().catch(() => {});
    preloadNext(); // the standby ayah was buffered from the old source
}

export function bindAudioUI() {

    // Menu strip: starting playback from here is "I'm done with the menu,
    // let me read along", so close it once audio has actually started
    // (not when the consent prompt was declined). Pause/resume/stop leave
    // it open.
    document.getElementById("btn-menu-audio-playpause").addEventListener("click", async () => {
        const wasIdle = audioState.sura == null;
        await togglePlayPause();
        if (wasIdle && audioState.sura != null) closeAllPanels();
    });
    document.getElementById("btn-menu-audio-label").addEventListener("click", async () => {
        if (audioState.sura == null) {
            await togglePlayPause();
            if (audioState.sura != null) closeAllPanels();
        } else {
            gotoPlayingAya({ force: true });
            closeAllPanels();
        }
    });
    document.getElementById("btn-menu-audio-stop").addEventListener("click", stopAudio);

    document.getElementById("btn-mini-playpause").addEventListener("click", togglePlayPause);
    document.getElementById("btn-mini-stop").addEventListener("click", stopAudio);
    document.getElementById("btn-mini-label").addEventListener("click", () => gotoPlayingAya({ force: true }));

    document.getElementById("server-select").addEventListener("change", e => {
        audioState.server = e.target.value;
        storage.setItem("quran-server", audioState.server);
        audioState.reader = validReader(audioState.server, storage.getItem(readerStorageKey(audioState.server)));
        populateReaderSelect();
        reloadCurrentAudioSource();
    });

    document.getElementById("reader-select").addEventListener("change", e => {
        audioState.reader = e.target.value;
        storage.setItem(readerStorageKey(audioState.server), audioState.reader);
        reloadCurrentAudioSource();
    });

    document.getElementById("autoadvance-toggle").addEventListener("change", e => {
        audioState.autoAdvance = e.target.checked;
        storage.setItem("quran-autoadvance", audioState.autoAdvance);
        if (audioState.autoAdvance) preloadNext();
    });

    const skipToggle = document.getElementById("skipsilence-toggle");
    skipToggle.checked = audioState.skipSilence;
    skipToggle.addEventListener("change", e => {
        audioState.skipSilence = e.target.checked;
        storage.setItem("quran-skipsilence", audioState.skipSilence);
        if (audioState.skipSilence && audioState.sura != null) {
            analyzeIfWanted(audioUrl(audioState.sura, audioState.aya));
            if (queuedNext) analyzeIfWanted(audioUrl(queuedNext.sura, queuedNext.aya));
        }
    });
}
