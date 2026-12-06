// A way out of a broken install, so nobody has to clear site data by hand.
//
// What can break: a service worker or cache from an older build, a download
// that stalled, a wasm that does not match the bundle. All of them end the same
// way, at the "loading" text. So when start-up fails (an exception, or no
// answer within WATCHDOG_MS) the app removes its service workers and caches --
// never the reader's own settings, bookmarks or position -- and reloads once.
// If that does not help either, it says so and offers a button.

const FLAG = "quran-recovered";     // sessionStorage: one automatic attempt per tab session
const WATCHDOG_MS = 30000;

export async function resetApp() {
    try {
        const regs = await navigator.serviceWorker?.getRegistrations?.() ?? [];
        await Promise.all(regs.map(r => r.unregister()));
    } catch (_) { /* nothing to unregister */ }
    try {
        for (const key of await globalThis.caches?.keys?.() ?? []) await caches.delete(key);
    } catch (_) { /* no Cache Storage */ }
}

function showFailure(err) {
    const box = document.getElementById("output") || document.body;
    box.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.style.cssText = "padding:1.5em;text-align:center;line-height:1.8;font-family:sans-serif";
    const msg = document.createElement("p");
    msg.textContent = "تعذر تحميل التطبيق. Could not load the app.";
    const detail = document.createElement("p");
    detail.style.cssText = "opacity:.6;font-size:.8em;direction:ltr";
    detail.textContent = String(err && err.message || err || "");
    const btn = document.createElement("button");
    btn.textContent = "إعادة المحاولة / Try again";
    btn.style.cssText = "font-size:1em;padding:.5em 1.2em";
    btn.onclick = async () => { await resetApp(); location.reload(); };
    wrap.append(msg, detail, btn);
    box.append(wrap);
}

export async function recover(err) {
    console.error("[recovery] start-up failed:", err);
    let again = true;
    try { again = !sessionStorage.getItem(FLAG); sessionStorage.setItem(FLAG, "1"); } catch (_) { /* private mode */ }
    if (!again) { showFailure(err); return; }
    await resetApp();
    location.reload();
}

let timer = null;
export function startWatchdog() {
    timer = setTimeout(() => recover(new Error("start-up took too long")), WATCHDOG_MS);
}

export function startupDone() {
    clearTimeout(timer);
    try { sessionStorage.removeItem(FLAG); } catch (_) { /* private mode */ }
}
