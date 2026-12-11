// Touch gestures for the bottom sheet on portrait phones:
//   swipe up on the reader      -> the menu follows the finger up
//   swipe down on an open sheet, or on the reader above it -> the sheet follows the finger down
// Release decides by distance and velocity; the stylesheet animates the rest.

import { sheetMode, dragBegin, dragTo, dragEnd, sheetHeight } from "./sheet.js";
import { isTipsOpen } from "./tips.js";
import { prepareMenuDrag, openPanel, closeAllPanels, closeAllPanelsUI } from "./panels.js";

const LOCK_PX        = 8;      // movement before the direction is decided
const LOCK_PX_LIST   = 14;    // same, when the touch began on a scrolling list: a
                              // list at its top must not turn an ordinary scroll
                              // attempt into a sheet drag after a few pixels
const COMMIT_FRACTION = 0.3;  // of the sheet height
const COMMIT_SPEED   = 0.5;   // px per ms

let st = null;

function scrollerOf(el, root) {
    for (; el && el !== root; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 1) {
            const oy = getComputedStyle(el).overflowY;
            if (oy === "auto" || oy === "scroll") return el;
        }
    }
    return null;
}

function onStart(e) {
    st = null;
    if (!sheetMode.matches || e.touches.length !== 1) return;
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (target.closest("input[type=range], select, textarea")) return;
    if (!document.getElementById("consent-backdrop").hidden || isTipsOpen()) return;

    const sheet = document.getElementById("sheet");
    const t = e.touches[0];
    const base = { x0: t.clientX, y0: t.clientY, locked: false, samples: [], lock: LOCK_PX };

    if (!sheet.hidden) {
        if (!sheet.classList.contains("open")) return;
        // Touching the sheet: a list inside it that is scrolled down keeps the
        // gesture. Touching the reader above the sheet: always a close swipe.
        if (sheet.contains(target)) {
            const sc = scrollerOf(target, sheet);
            if (sc && sc.scrollTop > 0) return;
            if (sc) base.lock = LOCK_PX_LIST;
        }
        st = { ...base, mode: "close" };
    } else {
        if (target.closest("#mini-player, #btn-menu")) return;
        st = { ...base, mode: "open" };
    }
}

function onMove(e) {
    if (!st) return;
    const t = e.touches[0];
    const dx = t.clientX - st.x0, dy = t.clientY - st.y0;

    if (!st.locked) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < st.lock) return;
        const vertical = Math.abs(dy) > 1.5 * Math.abs(dx);
        const right = st.mode === "close" ? dy > 0 : dy < 0;
        if (!vertical || !right) { st = null; return; }
        st.locked = true;
        st.anchorY = t.clientY;
        if (st.mode === "open") prepareMenuDrag();
        dragBegin();
        st.h = sheetHeight();
    }

    // No preventDefault() here and the listener is passive (see bindSheetGestures):
    // the reader has touch-action: none and the lists contain their overscroll, so
    // nothing needs cancelling, while a non-passive document-level touchmove makes
    // the browser wait for this script before it may start scrolling a list.
    const moved = t.clientY - st.anchorY; // + down, - up
    st.offset = st.mode === "close" ? Math.max(0, moved) : st.h + Math.min(0, moved);
    dragTo(st.offset);
    const now = performance.now();
    st.samples.push([now, t.clientY]);
    while (st.samples.length > 2 && now - st.samples[0][0] > 100) st.samples.shift();
}

function velocity(st) {
    const s = st.samples;
    if (s.length < 2) return 0;
    const [t0, y0] = s[0], [t1, y1] = s[s.length - 1];
    return t1 > t0 ? (y1 - y0) / (t1 - t0) : 0;
}

function finish(cancelled) {
    const s = st;
    st = null;
    if (!s || !s.locked) return;
    const v = cancelled ? 0 : velocity(s);
    if (s.mode === "close") {
        const commit = !cancelled && (v > COMMIT_SPEED ||
            (s.offset > s.h * COMMIT_FRACTION && v > -COMMIT_SPEED));
        if (commit) closeAllPanels();
    } else {
        const rise = s.h - s.offset;
        const commit = !cancelled && (v < -COMMIT_SPEED ||
            (rise > s.h * COMMIT_FRACTION && v < COMMIT_SPEED));
        if (commit) openPanel("panel-menu");
        else closeAllPanelsUI();
    }
    dragEnd();
}

export function bindSheetGestures() {
    document.addEventListener("touchstart",  onStart, { passive: true });
    document.addEventListener("touchmove",   onMove,  { passive: true });
    // A touch that may become a sheet drag on the reader is cancelled from its
    // first move: an uncancelled move makes Chrome swallow the click of the
    // next tap (see ViewPager._touchMove). Cancelling a move does not cancel
    // the tap's own click. On the reader only, which has touch-action: none
    // and nothing to scroll; a non-passive listener on the document or the
    // sheet would hold up the scrolling of the lists (see onMove).
    document.querySelector(".pager-wrap").addEventListener("touchmove", e => {
        if (st && e.cancelable) e.preventDefault();
    }, { passive: false });
    document.addEventListener("touchend",    () => finish(false));
    document.addEventListener("touchcancel", () => finish(true));
}
