// Trailing-silence detection for the aya audio files.
//
// Some reciters' files end with a silent stretch of varying length. With
// auto-advance that becomes an audible pause between ayas. To skip it, the
// file is decoded once with the Web Audio API and scanned backwards for the
// last moment that is not silence; audio.js then starts the crossfade into
// the next aya at that point instead of at the end of the file.
//
// Reading the audio bytes needs either CORS headers from the audio server
// (browsers) or Android's own HTTP stack (the native bridge). Where neither
// works the analysis fails quietly and playback behaves as before.

import { nativeFetchBytes } from "../lib/native-bridge.js";

// ---- tuning ----
const WINDOW_SEC      = 0.01;   // analysis window
const ABS_FLOOR       = 0.002;  // about -54 dBFS: never treat anything quieter as sound
const REL_THRESHOLD   = 0.01;   // -40 dB relative to the loudest window of the file
const DECODE_RATE     = 16000;  // decoding at a low rate is enough and cheap
const MAX_CACHED      = 24;

const cache    = new Map(); // key -> {soundEnd, duration} | null (failed)
const inflight = new Map();
let warned = false;

const keyOf = url => {
    try { return new URL(url, location.href).href; } catch (e) { return String(url); }
};

async function fetchBytes(url) {
    const native = nativeFetchBytes(url);
    if (native) return native;
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.arrayBuffer();
}

// Where the last sound ends, in seconds from the start of the decoded audio.
function measure(audio) {
    const sr  = audio.sampleRate;
    const win = Math.max(1, Math.round(sr * WINDOW_SEC));
    const chans = [];
    for (let c = 0; c < audio.numberOfChannels; ++c) chans.push(audio.getChannelData(c));
    const n = Math.floor(audio.length / win);
    const level = new Float32Array(n);
    let peak = 0;
    for (let w = 0; w < n; ++w) {
        let worst = 0;
        for (const data of chans) {
            let sum = 0;
            for (let i = w * win, e = i + win; i < e; ++i) sum += data[i] * data[i];
            const rms = Math.sqrt(sum / win);
            if (rms > worst) worst = rms;
        }
        level[w] = worst;
        if (worst > peak) peak = worst;
    }
    const threshold = Math.max(ABS_FLOOR, peak * REL_THRESHOLD);
    let last = -1;
    for (let w = n - 1; w >= 0; --w) {
        if (level[w] > threshold) { last = w; break; }
    }
    return { soundEnd: (last + 1) * win / sr, duration: audio.duration };
}

// Starts (once per url) the download and analysis. Resolves when done,
// never rejects.
export function analyzeSilence(url) {
    const key = keyOf(url);
    if (!url || cache.has(key)) return Promise.resolve();
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
        try {
            const bytes = await fetchBytes(url);
            if (!bytes) throw new Error("download failed");
            const ctx = new OfflineAudioContext(1, 1, DECODE_RATE);
            const audio = await ctx.decodeAudioData(bytes);
            cache.set(key, measure(audio));
        } catch (e) {
            cache.set(key, null);
            if (!warned) {
                warned = true;
                console.warn("Silence skipping unavailable (audio could not be read, " +
                             "usually missing CORS headers on the audio server):", e);
            }
        } finally {
            inflight.delete(key);
            while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
        }
    })();
    inflight.set(key, p);
    return p;
}

// {soundEnd, duration} once analysed, otherwise null.
export function silenceInfo(url) {
    return cache.get(keyOf(url)) || null;
}
