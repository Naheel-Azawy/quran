// Everything the web UI needs from an optional Android host lives behind
// this one module. When running inside the Android WebView shell
// (clients/android), MainActivity injects a JavascriptInterface object
// named "Android" before any page script runs; every other module talks
// to the small surface below instead of poking window.Android (or
// localStorage/fetch) directly. In a plain browser window.Android simply
// doesn't exist, so everything below falls back to normal web APIs and
// the exact same JS runs unmodified either way.

const android = typeof window !== "undefined" && window.Android ? window.Android : null;

export const isNative = !!android;

export function getAndroidBridge() {
    return android;
}

// ---------- key/value storage (replaces localStorage) ----------
//
// Mirrors localStorage's `[key]` semantics closely enough for this app's
// existing call sites (`storage.getItem(k) !== undefined`, `|| default`),
// backed by SharedPreferences on Android instead of the WebView's own
// (per-origin, occasionally cleared) DOM storage.

export const storage = {
    getItem(key) {
        if (android) {
            const v = android.storageGet(key);
            return (v === null || v === undefined) ? undefined : v;
        }
        return (key in localStorage) ? localStorage[key] : undefined;
    },
    setItem(key, value) {
        if (android) {
            android.storageSet(key, String(value));
            return;
        }
        localStorage[key] = value;
    },
    // Drops a key. An Android build from before storageRemove existed gets an
    // empty value instead, which every reader treats as "nothing stored".
    removeItem(key) {
        if (android) {
            if (typeof android.storageRemove === "function") android.storageRemove(key);
            else android.storageSet(key, "");
            return;
        }
        localStorage.removeItem(key);
    },
};

// ---------- network (replaces fetch() for external tafsir mirrors) ----------
//
// Android performs the actual HTTP request (so it's a real Android
// network request, subject to the OS's own connectivity/battery
// policies, not a WebView one) on a background thread, then calls back
// into __nativeFetchResolve() via WebView.evaluateJavascript().

let fetchSeq = 0;
const pendingFetches = new Map();

window.__nativeFetchResolve = (id, ok, status, body) => {
    const resolve = pendingFetches.get(id);
    if (!resolve) return;
    pendingFetches.delete(id);
    resolve({ ok: !!ok, status, body });
};

// Resolves to a small subset of the Response shape: { ok, status, body }
// (body already decoded as text). Returns null -- not a promise -- when
// there's no native bridge, so callers know to fall back to window.fetch
// themselves rather than getting a promise that never settles.
export function nativeFetchText(url) {
    if (!android) return null;
    const id = String(++fetchSeq);
    return new Promise(resolve => {
        pendingFetches.set(id, resolve);
        android.fetchText(url, id);
    });
}

// Fetches a URL and normalizes the result to { ok, status, body }, using
// Android's own HTTP stack when available and window.fetch() otherwise.
export async function fetchText(url) {
    const native = nativeFetchText(url);
    if (native) return native;
    try {
        const res = await fetch(url);
        return { ok: res.ok, status: res.status, body: await res.text() };
    } catch (e) {
        return { ok: false, status: 0, body: "" };
    }
}

// Raw bytes of a URL through Android's own HTTP stack (no CORS rules apply
// there), as a promise of an ArrayBuffer, or null when the request failed.
// Returns null -- not a promise -- when there is no native bridge.
let bytesSeq = 0;
const pendingBytes = new Map();

window.__nativeBytesResolve = (id, ok, b64) => {
    const resolve = pendingBytes.get(id);
    if (!resolve) return;
    pendingBytes.delete(id);
    if (!ok) { resolve(null); return; }
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; ++i) bytes[i] = bin.charCodeAt(i);
    resolve(bytes.buffer);
};

export function nativeFetchBytes(url) {
    if (!android) return null;
    const id = String(++bytesSeq);
    return new Promise(resolve => {
        pendingBytes.set(id, resolve);
        android.fetchBytes(url, id);
    });
}

// ---------- app-private files (offline editions) ----------
//
// Paths are relative to the app's private "offline/" directory; the host
// rejects anything that would leave it. All of these are null/false when
// there is no native bridge.

export const hasNativeFiles = !!(android && android.fileExists);

export function nativeFileExists(relPath) { return hasNativeFiles && !!android.fileExists(relPath); }
export function nativeFileWrite(relPath, text) { return hasNativeFiles && !!android.fileWrite(relPath, text); }
export function nativeFileDelete(relPath) { return hasNativeFiles && !!android.fileDelete(relPath); }
// Total size in bytes of a file or of everything under a directory.
export function nativeFileSize(relPath) { return hasNativeFiles ? Number(android.fileSize(relPath)) : 0; }

let fileSeq = 0;
const pendingFileOps = new Map();
const pendingProgress = new Map();

// Progress of a binary download: (id, bytesWritten, totalBytes or -1).
window.__nativeFileProgress = (id, written, total) => {
    const cb = pendingProgress.get(id);
    if (cb) cb(Number(written), Number(total));
};

// One callback serves both async file operations: (id, ok, status, text).
window.__nativeFileResolve = (id, ok, status, text) => {
    const resolve = pendingFileOps.get(id);
    if (!resolve) return;
    pendingFileOps.delete(id);
    pendingProgress.delete(id);
    resolve({ ok: !!ok, status, text });
};

// Streams a URL to relPath through Android's HTTP stack. The host writes a
// temporary file and renames it only after a complete, JSON-looking
// download, so an existing file is always whole. Resolves { ok, status }.
export function nativeDownloadFile(url, relPath) {
    if (!hasNativeFiles) return null;
    const id = `d${++fileSeq}`;
    return new Promise(resolve => {
        pendingFileOps.set(id, resolve);
        android.downloadFile(url, relPath, id);
    });
}

// Same as nativeDownloadFile for audio and other binary files: no check that
// the content looks like JSON; instead the host verifies the byte count and,
// when given, the SHA-256 (hex). Pass 0 and "" when they are unknown.
// Status -3 means the check failed. onProgress(written, total) is called a
// few times a second; total is -1 when not known.
export function nativeDownloadBinary(url, relPath, bytes, sha256, onProgress) {
    if (!hasNativeFiles) return null;
    const id = `b${++fileSeq}`;
    return new Promise(resolve => {
        pendingFileOps.set(id, resolve);
        if (onProgress) pendingProgress.set(id, onProgress);
        android.downloadBinary(url, relPath, Number(bytes) || 0, sha256 || "", id);
    });
}

// Absolute path of a stored file, usable as an audio source on Android.
export function nativeFilePath(relPath) { return hasNativeFiles ? String(android.filePath(relPath)) : ""; }

// Reads a text file. Resolves { ok, text }.
export function nativeFileRead(relPath) {
    if (!hasNativeFiles) return null;
    const id = `r${++fileSeq}`;
    return new Promise(resolve => {
        pendingFileOps.set(id, resolve);
        android.fileRead(relPath, id);
    });
}
