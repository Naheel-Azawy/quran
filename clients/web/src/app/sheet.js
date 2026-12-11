// Low-level control of the shared #sheet: height morphing and drag offsets.
// Has no dependencies so that panels.js, navigation.js and the gesture
// module can all use it.

const MORPH_MS = 220;

// Phone-like windows: portrait and narrow, or any window so tall and thin that
// the page fills its whole width and leaves no side margin for buttons
// (a page is 0.576 times as wide as it is tall). Keep in sync with the
// @media blocks marked "sheet mode" in style.css.
export const sheetMode = window.matchMedia(
    "(max-aspect-ratio: 7/10), (max-width: 700px) and (orientation: portrait)");

let morphTimer = null;

const sheetEl    = () => document.getElementById("sheet");
const backdropEl = () => document.getElementById("overlay-backdrop");

export function isSheetVisible() {
    return !sheetEl().hidden;
}

function endMorph() {
    clearTimeout(morphTimer);
    morphTimer = null;
    const s = sheetEl();
    s.style.height = "";
    s.classList.remove("morphing");
}

// Runs change() (which alters the sheet's content) and animates the sheet
// from its old height to its new natural height. Falls back to a plain
// change while the sheet is not showing.
export function morph(change) {
    const s = sheetEl();
    if (s.hidden || !s.classList.contains("open")) { change(); return; }
    const h0 = s.offsetHeight; // current, also mid-morph
    endMorph();
    change();
    const h1 = s.offsetHeight; // natural height now
    if (Math.abs(h0 - h1) < 1) return;
    s.style.height = h0 + "px";
    void s.offsetHeight;
    s.classList.add("morphing");
    s.style.height = h1 + "px";
    morphTimer = setTimeout(endMorph, MORPH_MS + 60);
}

export function cancelMorph() {
    endMorph();
}

// ---- finger-following drag ----
// offset is the distance in px the sheet is pushed below its open position.
// Only used in sheet mode (see sheet-gesture.js), where #sheet's transform is a
// translateY.

let dragH = 1;   // sheet height while a drag lasts: measured once, not per move

export function dragBegin() {
    endMorph();
    sheetEl().classList.add("dragging");
    backdropEl().classList.add("dragging");
    dragH = sheetEl().offsetHeight || 1;
}

export function sheetHeight() {
    return sheetEl().offsetHeight;
}

// Moves are written to the sheet's own transform and never read back: reading
// a size here forces a layout on every touch move, and setting a custom
// property instead would restyle every element inside the sheet.
export function dragTo(offset) {
    const o = Math.max(0, Math.min(offset, dragH));
    sheetEl().style.transform = "translateY(" + o + "px)";
    backdropEl().style.opacity = String(1 - o / dragH);
}

// Hands control back to the stylesheet; the sheet animates from where the
// finger left it to whatever state (.open or closed) the caller set.
export function dragEnd() {
    const s = sheetEl(), b = backdropEl();
    s.classList.remove("dragging");
    b.classList.remove("dragging");
    s.style.removeProperty("transform");
    b.style.opacity = "";
}
