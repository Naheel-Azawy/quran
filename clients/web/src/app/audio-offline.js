// Offline copies of whole-sura recitations (Android only), managed from the
// "Audio downloads" page reached from the settings.
//
// The unit is one sura of one reciter: the mp3 file plus a compact copy of
// its ayah timings. "Download all" queues the missing suras of a reciter;
// individual suras can be fetched or deleted from the expanded list. The
// queue downloads one file at a time, with the same consent as playback.
// A sura counts as downloaded once its timings file exists, which is
// written after the audio file. Pressing Cancel stops the queue after the
// file in progress; files already stored are kept.
//
// audio-sura.js's getPlan() prefers a downloaded copy, so playback uses it
// without any further wiring and works without a connection.

import {
    hasNativeFiles, nativeFileExists, nativeFileWrite, nativeFileDelete,
    nativeFileSize, nativeDownloadBinary,
} from "../lib/native-bridge.js";
import { fetchPlan, dirOf, mp3Of, planOf, serializePlan, forgetPlans } from "./audio-sura.js";
import { SERVERS } from "./audio.js";
import { ensureServerConsent, askChoice } from "./consent.js";
import { suraNames } from "../engine/quran-index.js";
import { toArabicDigits } from "../lib/text-utils.js";
import { t } from "./strings.js";
import { makeProgressBar, startActivity, updateActivity, endActivity } from "./activity.js";

const SURAH_COUNT = 114;
const SERVER = "mp3quran";

const el = id => document.getElementById(id);
const isStored = (code, sura) => nativeFileExists(planOf(code, sura));
const storedCount = code => {
    let n = 0;
    for (let s = 0; s < SURAH_COUNT; ++s) if (isStored(code, s)) ++n;
    return n;
};

function sizeLabel(bytes) {
    const mb = bytes / (1024 * 1024);
    return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

// ---------- download ----------

async function downloadSura(code, sura, onProgress) {
    if (isStored(code, sura)) return { ok: true };
    const plan = await fetchPlan(code, sura).catch(e => ({ error: e }));
    if (plan.error) {
        const kind = plan.error.userMessage;
        return { error: kind === "timings" ? `${t("audio.error.timings")} (${plan.error.detail})`
                      : kind === "response" || kind === "reciter" ? t("audio.error.response")
                      : t("audio.error.network") };
    }
    const r = await nativeDownloadBinary(plan.url, mp3Of(code, sura), plan.bytes, plan.sha256, onProgress);
    if (!r?.ok) {
        nativeFileDelete(mp3Of(code, sura));
        return { error: r?.status === -3 ? t("audio.downloads.error.verify")
                      : r?.status === -4 ? t("audio.downloads.error.disk")
                      : r?.status > 0 ? t("audio.error.http", { status: r.status })
                      : t("audio.error.network") };
    }
    if (!nativeFileWrite(planOf(code, sura), serializePlan(plan))) {
        nativeFileDelete(mp3Of(code, sura));
        return { error: t("audio.downloads.error.disk") };
    }
    return { ok: true };
}

// ---------- queue ----------

let queue = [];           // { code, sura }
let active = null;        // { code, sura, cancelled }
let batch = { done: 0, total: 0 };
let message = "";
let expanded = "";        // reciter code whose suras are listed
let pumping = false;
let fileFraction = 0;     // progress of the file in flight, 0..1 (0 while its plan is fetched)
let bars = { readers: new Map(), sura: null };   // live bars of the open page, updated in place

// Overall progress of the batch: finished suras plus the part of the current one.
const overall = () => batch.total ? (batch.done + fileFraction) / batch.total : null;
const activityLabel = () => t("audio.downloads.activity", { done: Math.min(batch.done + 1, batch.total), total: batch.total });

function paintProgress() {
    updateActivity("audio-dl", { fraction: overall(), label: activityLabel() });
    for (const bar of bars.readers.values()) bar.set(overall());
    bars.sura?.set(fileFraction);
}

const queuedFor = code => queue.some(j => j.code === code) || active?.code === code;

function enqueue(code, suras) {
    message = "";
    // Suras already stored count as done, so "n of m" runs over the whole
    // request (a reciter with 3 of 114 stored starts at "4 of 114").
    let have = 0, added = 0;
    for (const sura of suras) {
        if (isStored(code, sura)) { ++have; continue; }
        if (queue.some(j => j.code === code && j.sura === sura) ||
            (active && active.code === code && active.sura === sura)) continue;
        queue.push({ code, sura });
        ++added;
    }
    if (added) { batch.total += added + have; batch.done += have; }
    render();
    pump();
}

function cancelQueue(code) {
    const kept = queue.filter(j => j.code !== code);
    batch.total -= queue.length - kept.length;
    queue = kept;
    if (active?.code === code) active.cancelled = true;
    render();
}

async function pump() {
    if (pumping) return;
    pumping = true;
    while (queue.length) {
        const job = queue.shift();
        active = { ...job, cancelled: false };
        fileFraction = 0;
        startActivity("audio-dl", activityLabel(), overall());
        render();
        const allowed = await ensureServerConsent("audio", SERVER, SERVERS[SERVER].name, SERVERS[SERVER].origin);
        let res = allowed ? await downloadSura(job.code, job.sura, (w, total) => {
            fileFraction = total > 0 ? Math.min(1, w / total) : 0;
            paintProgress();
        }) : { denied: true };
        active = null;
        fileFraction = 0;
        ++batch.done;
        forgetPlans();
        if (res.denied || res.error) {
            // a server or storage problem would repeat for every queued sura
            queue = [];
            message = res.denied ? t("audio.error.consentDenied")
                                 : t("audio.downloads.failed", { reason: res.error });
        }
        render();
    }
    batch = { done: 0, total: 0 };
    pumping = false;
    endActivity("audio-dl");
    render();
}

async function deleteSuras(code, suras, label) {
    const choice = await askChoice("audio", {
        message: t(suras.length > 1 ? "audio.downloads.deleteAllConfirm" : "audio.downloads.deleteConfirm"),
        label,
        remember: null,
        no: t("common.cancel"),
        yes: t("audio.downloads.delete"),
    });
    if (choice !== "yes") return;
    for (const s of suras) {
        if (active?.code === code && active.sura === s) continue;
        nativeFileDelete(planOf(code, s));   // first, so a half-deleted sura is never "stored"
        nativeFileDelete(mp3Of(code, s));
    }
    forgetPlans();
    render();
}

// ---------- page ----------

function button(label, cls, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
}

function suraRow(code, sura) {
    const row = document.createElement("div");
    row.className = "book-row book-subrow";
    const info = document.createElement("div");
    info.className = "book-info";
    const name = document.createElement("span");
    name.className = "book-name";
    name.textContent = `${toArabicDigits(sura + 1)}. ${suraNames[sura]}`;
    info.append(name);
    const actions = document.createElement("div");
    actions.className = "book-actions";
    const busy = active?.code === code && active.sura === sura;
    const waiting = queue.some(j => j.code === code && j.sura === sura);
    if (busy) {
        const bar = makeProgressBar();
        bar.set(fileFraction || null);
        bars.sura = bar;
        info.append(bar.el);
    } else if (waiting) {
        actions.append(button(t("common.cancel"), "btn-secondary", () => {
            queue = queue.filter(j => !(j.code === code && j.sura === sura));
            --batch.total;
            render();
        }));
    } else if (isStored(code, sura)) {
        actions.append(button(t("audio.downloads.delete"), "btn-danger", () => deleteSuras(code, [sura], name.textContent)));
    } else {
        actions.append(button(t("audio.downloads.download"), "btn-primary", () => enqueue(code, [sura])));
    }
    row.append(info, actions);
    return row;
}

function readerRow(reader) {
    const code = reader.id;
    const row = document.createElement("div");
    row.className = "book-row";
    const info = document.createElement("div");
    info.className = "book-info";
    const name = document.createElement("span");
    name.className = "book-name";
    name.textContent = reader.name;
    const status = document.createElement("span");
    status.className = "book-status";
    const n = storedCount(code);
    const size = n ? ` (${sizeLabel(nativeFileSize(dirOf(code)))})` : "";
    status.textContent = queuedFor(code)
        ? t("audio.downloads.progress", { done: batch.done, total: batch.total })
        : t("audio.downloads.count", { count: n, total: SURAH_COUNT }) + size;
    info.append(name, status);
    if (queuedFor(code)) {
        const bar = makeProgressBar();
        bar.set(overall());
        bars.readers.set(code, bar);
        info.append(bar.el);
    }

    const actions = document.createElement("div");
    actions.className = "book-actions";
    if (queuedFor(code)) {
        actions.append(button(t("common.cancel"), "btn-secondary", () => cancelQueue(code)));
    } else {
        if (n < SURAH_COUNT) {
            const all = Array.from({ length: SURAH_COUNT }, (_, i) => i);
            actions.append(button(t("audio.downloads.all"), "btn-primary", () => enqueue(code, all)));
        }
        if (n > 0) {
            const stored = Array.from({ length: SURAH_COUNT }, (_, i) => i).filter(i => isStored(code, i));
            actions.append(button(t("audio.downloads.deleteAll"), "btn-danger", () => deleteSuras(code, stored, reader.name)));
        }
    }
    actions.append(button(expanded === code ? t("audio.downloads.hideSuras") : t("audio.downloads.suras"),
        "btn-secondary", () => { expanded = expanded === code ? "" : code; render(); }));
    row.append(info, actions);
    return row;
}

function render() {
    const list = el("audio-downloads-list");
    if (!list || el("panel-audio-downloads").hidden) return;
    const scroll = list.scrollTop;
    list.replaceChildren();
    bars = { readers: new Map(), sura: null };
    for (const reader of SERVERS[SERVER].readers) {
        list.appendChild(readerRow(reader));
        if (expanded === reader.id) {
            for (let s = 0; s < SURAH_COUNT; ++s) list.appendChild(suraRow(reader.id, s));
        }
    }
    el("audio-downloads-summary").textContent = t("audio.downloads.summary", { size: sizeLabel(nativeFileSize("audio")) });
    const msg = el("audio-downloads-message");
    msg.textContent = message;
    msg.hidden = !message;
    list.scrollTop = scroll;
}

export function initAudioOffline() {
    if (!hasNativeFiles) return;
    el("audio-downloads-group").hidden = false;
    el("btn-audio-downloads").addEventListener("click", () => { message = ""; render(); });
}
