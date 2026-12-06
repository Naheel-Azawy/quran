// Whole-sura audio with ayah timings (mp3quran.net API v4).
//
// Unlike the per-ayah servers, one file holds a complete sura and a second
// request returns where each ayah starts and ends in it. Playback seeks to
// the start of the chosen ayah and follows the position to know which ayah
// is being recited (see audio.js); downloads store the file and a compact
// copy of the timings (see audio-offline.js).
//
// Nothing here touches the DOM or the player. The pure functions
// (parseTimings, ayaAtMs) are exported for tests.

import { suraAyaCount } from "../engine/quran-index.js";
import { fetchText, nativeFileExists, nativeFileRead, hasNativeFiles } from "../lib/native-bridge.js";

export const MP3QURAN_API = "https://api.mp3quran.net/v4";

// A reciter code is "name/rN" (for example "mishary-alafasy/r1"). It goes
// into a URL path and a storage path, so only that shape is accepted.
export function validCode(code) {
    return /^[a-z0-9][a-z0-9-]*\/r[0-9]+$/.test(code || "");
}

// Storage paths: audio/<name>_<rN>/<sura>.mp3 and .json (timings).
export const dirOf    = code => `audio/${code.replace("/", "_")}`;
export const mp3Of    = (code, sura) => `${dirOf(code)}/${sura + 1}.mp3`;
export const planOf   = (code, sura) => `${dirOf(code)}/${sura + 1}.json`;

// ---------- parsing ----------

// Turns the ayah-timings response into per-ayah start/end times (ms),
// indexed by 0-based ayah. Entries with an ayah number below 1 are not
// ayahs of the sura: 0 is the basmalah recited before the first ayah of
// most suras (its start is kept as `intro`), -1 is the istiadhah.
//
// The data has quirks that are handled rather than rejected:
//  - an ayah listed twice in a row (some reciters' data splits one ayah in
//    two segments, e.g. 2:219) is one ayah from the first start to the last end;
//  - a run of ayahs listed again later (al-Ajamy's 4:40 to 4:42 are recited
//    twice in the file) is a repetition in the recording. The ayah's own
//    start and end are those of its first occurrence, used for jumping to
//    it and for stopping after it; the repetition is kept as extra
//    segments, so the highlight follows what is actually being recited.
// Anything else that does not describe exactly the sura's ayahs, each at
// least once and in time order, is refused so a wrong response is never
// used. Returns { plan } or { problem } (a short description for the log
// and the error message).
//
// plan = { starts, ends, intro, segAya, segStart }: starts/ends per ayah
// (first occurrence), segAya/segStart the time-ordered segments.
export function analyzeTimings(json, sura) {
    const rows = json?.data?.ayahs;
    const count = suraAyaCount[sura];
    if (!Array.isArray(rows)) return { problem: "no ayah list" };
    if (json?.data?.complete === false) return { problem: "marked incomplete" };

    const starts = new Array(count).fill(-1);
    const ends   = new Array(count).fill(-1);
    const segAya = [], segStart = [], segEnd = [];
    let intro = -1;
    let previous = null;   // ayah number of the previous row
    for (const row of rows) {
        if (!Array.isArray(row) || row.length < 3) return { problem: "malformed row" };
        const [n, s, e] = row;
        if (![n, s, e].every(Number.isFinite) || s < 0 || e < s) return { problem: `bad times for ayah ${n}` };
        if (n === 0) { intro = intro < 0 ? s : Math.min(intro, s); previous = n; continue; }
        if (n < 1) { previous = n; continue; }
        if (n > count) return { problem: `ayah ${n} beyond the ${count} of the sura` };
        const last = segAya.length - 1;
        if (previous === n && last >= 0) {
            segEnd[last] = Math.max(segEnd[last], e);                // second half of one ayah
            if (starts[n - 1] === segStart[last]) ends[n - 1] = segEnd[last];   // it is the first occurrence
        } else {
            if (last >= 0 && s < segStart[last]) return { problem: `ayah ${n} out of time order` };
            segAya.push(n - 1); segStart.push(s); segEnd.push(e);
            if (starts[n - 1] === -1) { starts[n - 1] = s; ends[n - 1] = e; }   // first occurrence
        }
        previous = n;
    }
    for (let i = 0; i < count; ++i) {
        if (starts[i] < 0) return { problem: `ayah ${i + 1} missing` };
        if (i > 0 && starts[i] < starts[i - 1]) return { problem: `ayah ${i + 1} starts before ayah ${i}` };
    }
    if (intro < 0 || intro > starts[0]) intro = starts[0];
    return { plan: { starts, ends, intro, segAya, segStart } };
}

export function parseTimings(json, sura) {
    return analyzeTimings(json, sura).plan ?? null;
}

// 0-based ayah being recited at `ms`: that of the last segment that has
// started. The basmalah and any silence before the first ayah count as the
// first segment's ayah.
export function ayaAtMs(plan, ms) {
    const t = plan.segStart, a = plan.segAya;
    let lo = 0, hi = t.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (t[mid] <= ms) lo = mid; else hi = mid - 1;
    }
    return a[lo];
}

// Where playback of `aya` begins, in seconds.
export function startSeconds(plan, aya) {
    return (aya === 0 ? plan.intro : plan.starts[aya]) / 1000;
}

// When `aya` is over, in seconds: its own end, or the start of the next one
// when that is earlier, and never before it began.
export function endSeconds(plan, aya) {
    const own = plan.ends[aya];
    const next = aya + 1 < plan.starts.length ? plan.starts[aya + 1] : Infinity;
    return Math.max(plan.starts[aya], Math.min(own, next)) / 1000;
}

// ---------- plans ----------

// A plan: { url, bytes, sha256, starts, ends, intro, local }.
// `local` is true when it was read from a downloaded copy.
const cache = new Map();   // "code#sura" -> plan, a few most recent

function remember(key, plan) {
    cache.delete(key);
    cache.set(key, plan);
    while (cache.size > 6) cache.delete(cache.keys().next().value);
    return plan;
}

function fail(message) { return Object.assign(new Error(message), { userMessage: message }); }

async function getJson(url) {
    const r = await fetchText(url);
    if (!r.ok) throw fail(r.status ? `HTTP ${r.status}` : "network");
    try { return JSON.parse(r.body); } catch (e) { throw fail("response"); }
}

// Reads a plan from the downloaded copy of the sura, or null.
async function localPlan(code, sura) {
    if (!hasNativeFiles || !nativeFileExists(mp3Of(code, sura))) return null;
    const r = await nativeFileRead(planOf(code, sura));
    if (!r?.ok) return null;
    try {
        const p = JSON.parse(r.text);
        const ok = Array.isArray(p.starts) && p.starts.length === suraAyaCount[sura] &&
                   Array.isArray(p.ends) && p.ends.length === p.starts.length && Number.isFinite(p.intro);
        if (!ok) return null;
        // copies stored before repetitions were supported have no segments
        if (!Array.isArray(p.segAya) || p.segAya.length !== p.segStart?.length) {
            p.segAya = p.starts.map((_, i) => i);
            p.segStart = p.starts.slice();
        }
        return { ...p, local: true };
    } catch (e) { return null; }
}

export async function fetchPlan(code, sura) {
    if (!validCode(code)) throw fail("reciter");
    const base = `${MP3QURAN_API}/recitations/${code}/surahs/${sura + 1}`;
    const [info, timing] = await Promise.all([getJson(base), getJson(`${base}/ayah-timings`)]);
    const file = info?.data?.files?.original;
    if (typeof file?.url !== "string" || !/^https:\/\//.test(file.url)) throw fail("response");
    const { plan: t, problem } = analyzeTimings(timing, sura);
    if (!t) {
        console.warn(`mp3quran timings for ${code}, sura ${sura + 1}: ${problem}`);
        throw Object.assign(fail("timings"), { detail: problem });
    }
    return {
        url: file.url,
        bytes: Number(file.bytes) > 0 ? Number(file.bytes) : 0,
        sha256: typeof file.sha256 === "string" ? file.sha256 : "",
        ...t,
        local: false,
    };
}

// Plan for playing: the downloaded copy when there is one (no network at
// all), otherwise the API. Plans are cached, so downloading or deleting a
// sura must call forgetPlans() for the next play to notice.
export async function getPlan(code, sura) {
    const key = `${code}#${sura}`;
    const hit = cache.get(key);
    if (hit) return remember(key, hit);
    const local = await localPlan(code, sura);
    return remember(key, local || await fetchPlan(code, sura));
}

// The plan of a downloaded sura, or null when there is no downloaded copy.
// Needs no network, so playing from it needs no permission to connect.
export async function peekLocalPlan(code, sura) {
    const key = `${code}#${sura}`;
    const hit = cache.get(key);
    if (hit?.local) return remember(key, hit);
    const local = await localPlan(code, sura);
    return local ? remember(key, local) : null;
}

export function forgetPlans() { cache.clear(); }

// The compact form stored next to a downloaded file.
export function serializePlan(plan) {
    return JSON.stringify({ starts: plan.starts, ends: plan.ends, intro: plan.intro,
                            segAya: plan.segAya, segStart: plan.segStart });
}
