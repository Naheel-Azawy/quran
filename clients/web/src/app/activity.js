// What the app is busy with, shown as thin progress bars at the top of the
// screen (above the panels, so it is visible wherever the user is):
// loading a recitation or a tafsir, and downloads running in the background.
//
//   startActivity(id, label)            indeterminate bar
//   updateActivity(id, { fraction, label })   fraction 0..1, or null for indeterminate
//   endActivity(id)
//
// makeProgressBar() builds the same kind of bar for use inside a list row.

const rows = new Map();   // id -> { el, bar, label }

function host() { return document.getElementById("activity"); }

export function makeProgressBar() {
    const el = document.createElement("div");
    el.className = "pbar";
    el.setAttribute("role", "progressbar");
    el.setAttribute("aria-valuemin", "0");
    el.setAttribute("aria-valuemax", "100");
    const fill = document.createElement("span");
    el.appendChild(fill);
    const bar = {
        el,
        // fraction in 0..1, or null/NaN for "working, amount unknown"
        set(fraction) {
            if (fraction == null || !isFinite(fraction)) {
                el.classList.add("indeterminate");
                el.removeAttribute("aria-valuenow");
                fill.style.width = "";
            } else {
                const f = Math.max(0, Math.min(1, fraction));
                el.classList.remove("indeterminate");
                el.setAttribute("aria-valuenow", String(Math.round(f * 100)));
                fill.style.width = `${(f * 100).toFixed(1)}%`;
            }
        },
    };
    bar.set(null);
    return bar;
}

export function startActivity(id, label, fraction = null) {
    const h = host();
    if (!h) return;
    let row = rows.get(id);
    if (!row) {
        const el = document.createElement("div");
        el.className = "activity-row";
        const bar = makeProgressBar();
        const text = document.createElement("span");
        text.className = "activity-label";
        el.append(bar.el, text);
        row = { el, bar, text };
        rows.set(id, row);
        h.appendChild(el);
    }
    row.text.textContent = label || "";
    row.bar.set(fraction);
    h.hidden = false;
}

export function updateActivity(id, { fraction, label } = {}) {
    const row = rows.get(id);
    if (!row) return;
    if (label !== undefined) row.text.textContent = label;
    if (fraction !== undefined) row.bar.set(fraction);
}

export function endActivity(id) {
    const row = rows.get(id);
    if (!row) return;
    row.el.remove();
    rows.delete(id);
    const h = host();
    if (h && !rows.size) h.hidden = true;
}

export function hasActivity(id) { return rows.has(id); }
