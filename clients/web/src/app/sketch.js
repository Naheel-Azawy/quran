// Drawing on the pages: a pen, a highlighter and an eraser over the text.
//
// Every page carries a transparent <canvas> (attachPage, called by the pager's
// page renderer) that fills the page box. A stroke is kept in coordinates
// relative to that box (a 4096 grid, see sketch-store.js), so a sketch follows
// the page through resizes, spreads and pinch zoom, and is redrawn from the
// stored strokes whenever the page is rebuilt.
//
// Who draws:
//   - a stylus (PointerEvent.pointerType "pen": S Pen, Apple Pencil, ...) always
//     does. "Pen present" starts with the first pen event, hovering included,
//     and ends when the pen leaves (or has been silent for PEN_IDLE_MS);
//   - a finger or the mouse does while the drawing switch of the menu is on.
// A pen tap that moves less than TAP_PX is not a stroke but a tap: it reaches
// the page and opens the aya, as a finger tap does.
//
// While a stroke is drawn, its touches are kept from the page swipe, the pinch
// zoom and the sheet gestures. Those listen to touch events, which a pointer
// event cannot cancel, so a capture listener on the window stops them first
// (see swallowTouch). A second finger drops the stroke and lets the pinch
// through: drawing never takes zoom away.
//
// The eraser removes whole strokes it touches. Undo (current page only) goes
// back one stroke or one erase.

import { storage } from "../lib/native-bridge.js";
import { t } from "./strings.js";
import { injectIcons } from "./icons.js";
import {
    GRID, STROKE_MAX_POINTS, loadStrokes, saveStrokes, simplify,
} from "./sketch-store.js";

// Colours are indexes (stored with the stroke). 0 is the page's own text colour,
// so black ink does not vanish on the black theme and white does not on the
// white one.
export const PALETTE = [
    { id: "ink",    css: null },
    { id: "red",    css: "#e53935" },
    { id: "blue",   css: "#1e88e5" },
    { id: "green",  css: "#2e9d4f" },
    { id: "yellow", css: "#f9c80e" },
    { id: "pink",   css: "#ec407a" },
];
const DEFAULT_COLOR = { pen: 1, marker: 4 };

const PEN_WIDTH     = 0.0042;  // of the page width
const MARKER_WIDTH  = 0.034;
const MARKER_ALPHA  = 0.45;
const ERASER_RADIUS = 0.022;   // of the page width
const MIN_STEP_PX   = 1.2;     // closer points than this are dropped
const SIMPLIFY_EPS  = 1.4;     // grid units (page width / 4096 each)
const TAP_PX        = 4;       // a pen stroke shorter than this is a tap
const TAP_MS        = 300;
const PEN_IDLE_MS   = 4000;    // pen events stop: the pen is gone
const PEN_LEAVE_MS  = 1200;    // after the pen reports leaving, unless it comes back
const CLICK_GUARD_MS = 250;    // after a stroke, the click it may produce is dropped

const TOOLS = ["pen", "marker", "eraser"];

let output = null;

const state = {
    tool: "pen",
    colors: { ...DEFAULT_COLOR },
    manual: false,       // the menu's switch: finger and mouse draw
    penPresent: false,   // a stylus is in use
};

let live = null;           // the stroke being drawn
let touchGuard = false;    // a drawing touch is down: keep it from the page's own gestures
let clickGuardUntil = 0;
let penTimer = null;
let repaintQueued = false;
let undoStack = [];        // [{ page, before }], current page only
let onChangeHook = () => {};

export const isDrawing = () => state.manual || state.penPresent;

// ---------- settings kept between visits ----------

function loadSettings() {
    const tool = storage.getItem("quran-pen-tool");
    if (TOOLS.includes(tool)) state.tool = tool;
    try {
        const c = JSON.parse(storage.getItem("quran-pen-colors") || "{}");
        for (const k of ["pen", "marker"]) {
            if (Number.isInteger(c[k]) && c[k] >= 0 && c[k] < PALETTE.length) state.colors[k] = c[k];
        }
    } catch (_) { /* damaged: the defaults stand */ }
}

function saveSettings() {
    storage.setItem("quran-pen-tool", state.tool);
    storage.setItem("quran-pen-colors", JSON.stringify(state.colors));
}

// ---------- painting ----------

function cssColor(colorIndex, ink) {
    return PALETTE[colorIndex]?.css || ink;
}

function tracePath(ctx, pts, W, H) {
    const n = pts.length / 2;
    const X = i => pts[2 * i] / GRID * W, Y = i => pts[2 * i + 1] / GRID * H;
    ctx.beginPath();
    ctx.moveTo(X(0), Y(0));
    if (n === 1) { ctx.lineTo(X(0) + 0.01, Y(0)); return; }
    // smooth: through the midpoints, the points themselves as control points
    for (let i = 1; i < n - 1; i++) {
        ctx.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
    }
    ctx.lineTo(X(n - 1), Y(n - 1));
}

// Draws strokes onto a context whose size in drawing units is W x H.
export function drawStrokes(ctx, W, H, strokes, ink, minWidth = 1) {
    ctx.lineCap = ctx.lineJoin = "round";
    for (const s of strokes) {
        tracePath(ctx, s.pts, W, H);
        ctx.strokeStyle = cssColor(s.color, ink);
        if (s.tool === "marker") {
            ctx.globalAlpha = MARKER_ALPHA;
            ctx.lineWidth = Math.max(W * MARKER_WIDTH, minWidth * 4);
        } else {
            ctx.globalAlpha = 1;
            ctx.lineWidth = Math.max(W * PEN_WIDTH, minWidth);
        }
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
}

const inkColor = () => getComputedStyle(document.body).getPropertyValue("--fg").trim() || "#000";

function strokesFor(canvas) {
    return live && live.canvas === canvas ? live.preview() : loadStrokes(Number(canvas.dataset.page));
}

function paintCanvas(canvas, ink = inkColor()) {
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw || !ch) return;
    const res = resolution(cw, ch);
    const w = Math.round(cw * res), h = Math.round(ch * res);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(res, 0, 0, res, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    drawStrokes(ctx, cw, ch, strokesFor(canvas), ink, 1.4);
    if (live && live.canvas === canvas && live.tool === "eraser" && live.cursor) {
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = ink;
        ctx.globalAlpha = .55;
        ctx.beginPath();
        ctx.arc(live.cursor[0], live.cursor[1], ERASER_RADIUS * cw, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
    }
}

const canvases = new Set();

// Pinch zoom scales the page as a picture, so strokes drawn at 1x go soft. The
// canvases are therefore redrawn for the current zoom (up to 3x, and no more
// than MAX_SIDE pixels) once it has settled.
const MAX_SIDE = 4096;
let zoomSource = () => 1;
let lastZoom = 1;
let zoomTimer = null;
export function setZoomSource(fn) { zoomSource = fn; }

function resolution(cw, ch) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const z = Math.max(1, Math.min(zoomSource(), 3));
    return Math.min(dpr * z, MAX_SIDE / Math.max(cw, ch));
}

function zoomMaybeChanged() {
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => {
        const z = Math.round(Math.min(zoomSource(), 3) * 4) / 4;
        if (z !== lastZoom) { lastZoom = z; queueRepaint(); }
    }, 250);
}

function paintAll() {
    const ink = inkColor();
    for (const c of canvases) {
        if (!c.isConnected) { canvases.delete(c); continue; }
        paintCanvas(c, ink);
    }
}

function queueRepaint() {
    if (repaintQueued) return;
    repaintQueued = true;
    requestAnimationFrame(() => { repaintQueued = false; paintAll(); });
}

const resizeObserver = new ResizeObserver(entries => {
    for (const e of entries) paintCanvas(e.target);
});

// A page has been built: give it its canvas.
export function attachPage(div, page) {
    const c = document.createElement("canvas");
    c.className = "sketch-canvas";
    c.dataset.page = page;
    div.appendChild(c);
    canvases.add(c);
    resizeObserver.observe(c);
    return c;
}

export function repaint() { queueRepaint(); }

// A thumbnail of a page's strokes, for the notes list.
export function paintThumb(canvas, strokes) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = canvas.clientWidth || 64, ch = canvas.clientHeight || 90;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStrokes(ctx, cw, ch, strokes, inkColor(), 1);
}

// ---------- strokes ----------

function gridPoint(canvas, clientX, clientY) {
    const r = canvas.getBoundingClientRect();   // includes pinch zoom, which is a transform
    const clamp = v => Math.max(0, Math.min(GRID - 1, Math.round(v * GRID)));
    return {
        gx: clamp((clientX - r.left) / r.width),
        gy: clamp((clientY - r.top) / r.height),
        px: (clientX - r.left) * canvas.clientWidth / r.width,     // css px of the unzoomed page
        py: (clientY - r.top) * canvas.clientHeight / r.height,
    };
}

// distance from (x, y) to the segment a-b
function segDist(x, y, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const k = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
    return Math.hypot(x - ax - k * dx, y - ay - k * dy);
}

function strokeHit(s, x, y, r, W, H) {
    const p = s.pts;
    const half = (s.tool === "marker" ? MARKER_WIDTH : PEN_WIDTH) * W / 2;
    let ax = p[0] / GRID * W, ay = p[1] / GRID * H;
    if (Math.hypot(x - ax, y - ay) <= r + half) return true;
    for (let i = 2; i < p.length; i += 2) {
        const bx = p[i] / GRID * W, by = p[i + 1] / GRID * H;
        if (segDist(x, y, ax, ay, bx, by) <= r + half) return true;
        ax = bx; ay = by;
    }
    return false;
}

function startStroke(e, canvas) {
    const page = Number(canvas.dataset.page);
    const eraserButton = e.pointerType === "pen" && (e.button === 5 || (e.buttons & 32));
    const tool = eraserButton ? "eraser" : state.tool;
    const p = gridPoint(canvas, e.clientX, e.clientY);
    const base = loadStrokes(page);
    live = {
        id: e.pointerId, type: e.pointerType, canvas, page, tool,
        color: state.colors[tool] ?? 0,
        t0: performance.now(),
        pts: [p.gx, p.gy], last: [p.px, p.py], length: 0,
        base, working: base, erased: false, cursor: [p.px, p.py],
        preview() {
            if (this.tool === "eraser") return this.working;
            return this.pts.length >= 2
                ? [...this.base, { tool: this.tool, color: this.color, pts: this.pts }]
                : this.base;
        },
    };
    if (tool === "eraser") eraseAt(p.px, p.py);
    queueRepaint();
}

function extendStroke(e) {
    const canvas = live.canvas;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of evs.length ? evs : [e]) {
        const p = gridPoint(canvas, ev.clientX, ev.clientY);
        live.cursor = [p.px, p.py];
        if (live.tool === "eraser") { eraseAt(p.px, p.py); continue; }
        if (Math.hypot(p.px - live.last[0], p.py - live.last[1]) < MIN_STEP_PX) continue;
        if (live.pts.length / 2 >= STROKE_MAX_POINTS) continue;
        live.length += Math.hypot(p.px - live.last[0], p.py - live.last[1]);
        live.last = [p.px, p.py];
        live.pts.push(p.gx, p.gy);
    }
    queueRepaint();
}

function eraseAt(x, y) {
    const W = live.canvas.clientWidth, H = live.canvas.clientHeight;
    const r = ERASER_RADIUS * W;
    const kept = live.working.filter(s => !strokeHit(s, x, y, r, W, H));
    if (kept.length !== live.working.length) { live.working = kept; live.erased = true; }
}

function refuse(reason) {
    showToast(t({ storage: "pen.storageFailed", page: "pen.pageFull" }[reason] || "pen.full"));
}

function commit(l) {
    let next;
    if (l.tool === "eraser") {
        if (!l.erased) return;
        next = l.working;
    } else {
        const isTap = l.length < TAP_PX && performance.now() - l.t0 < TAP_MS;
        if (isTap && l.type === "pen" && !state.manual) return "tap";
        if (l.pts.length < 4) l.pts.push(l.pts[0], l.pts[1]);   // a dot
        const pts = simplify(l.pts, SIMPLIFY_EPS);
        next = [...l.base, { tool: l.tool, color: l.color, pts }];
    }
    const res = saveStrokes(l.page, next);
    if (!res.ok) { refuse(res.reason); return; }
    undoStack.push({ page: l.page, before: l.base });
    if (undoStack.length > 50) undoStack.shift();
    onChangeHook();
    syncUI();
}

export function undo() {
    const last = undoStack.pop();
    if (!last) return;
    saveStrokes(last.page, last.before);
    paintAll();
    onChangeHook();
    syncUI();
}

// ---------- input ----------

function wantsDraw(e) {
    if (e.pointerType === "pen") return true;
    return state.manual && (e.pointerType === "touch" || (e.pointerType === "mouse" && e.button === 0));
}

function onPointerDown(e) {
    clickGuardUntil = 0;   // a new press: the click of the last stroke has come and gone
    if (e.pointerType === "pen") penSeen(PEN_IDLE_MS);
    if (live) {
        // a second finger: a pinch, not a stroke
        if (e.pointerId !== live.id) cancelLive();
        return;
    }
    if (!wantsDraw(e) || !e.isPrimary) return;
    const page = e.target.closest?.(".page");
    const canvas = page && page.querySelector("canvas.sketch-canvas");
    if (!canvas) return;
    startStroke(e, canvas);
    setTouchGuard(e.pointerType !== "mouse");
    // (no setPointerCapture: it would make the click of a pen tap land on #output
    // instead of the aya; the moves and the end are read on the window instead)
    e.preventDefault();
}

function onPointerMove(e) {
    if (e.pointerType === "pen") penSeen(PEN_IDLE_MS);
    if (!live || e.pointerId !== live.id) return;
    e.preventDefault();
    extendStroke(e);
}

function endStroke(e, cancelled) {
    if (!live || e.pointerId !== live.id) return;
    const l = live;
    live = null;
    let outcome;
    if (!cancelled) outcome = commit(l);
    // the click that ends a stroke must not open the aya under the pen; a pen
    // tap is the exception, it is meant as a click
    if (outcome !== "tap") clickGuardUntil = performance.now() + CLICK_GUARD_MS;
    // the touchend of this touch comes right after the pointerup and ends the
    // guard; a stylus on a desktop sends no touch events, so it is ended here too
    setTimeout(() => { if (!live) setTouchGuard(false); }, 300);
    queueRepaint();
}

function cancelLive() {
    if (!live) return;
    live = null;
    setTouchGuard(false);   // the touches that follow belong to the pinch
    queueRepaint();
}

// Touch events cannot be cancelled from pointer events, and the pager, the
// pinch zoom and the sheet gestures all work from touch events. A touch that
// draws is therefore stopped here, in the capture phase of the window, before
// any of them sees it. touchstart and touchend are only stopped, not
// cancelled, so that a tap still produces its click; touchmove is cancelled as
// well, since Chrome withholds the click of the next tap after a touch that
// moved uncancelled.
function swallowTouch(e) {
    if (!touchGuard || !output.contains(e.target)) return;
    e.stopImmediatePropagation();
    if (e.type === "touchmove" && e.cancelable) e.preventDefault();
    if ((e.type === "touchend" || e.type === "touchcancel") && e.touches.length === 0) setTouchGuard(false);
}

// The touchmove listener cannot be passive (it cancels), and a non-passive
// touchmove listener on the window makes the browser wait for the script
// before it scrolls a list anywhere in the app. So it is on the window only
// while a stroke is being drawn.
function setTouchGuard(on) {
    if (touchGuard === on) return;
    touchGuard = on;
    if (on) window.addEventListener("touchmove", swallowTouch, { capture: true, passive: false });
    else window.removeEventListener("touchmove", swallowTouch, { capture: true });
}

function onClickCapture(e) {
    if (state.manual || performance.now() < clickGuardUntil) {
        e.stopPropagation();
        e.preventDefault();
    }
}

function onContextMenu(e) {
    // a long press on a touch screen is "open the aya" (app.js); not in the
    // middle of a stroke, and not while drawing is on
    if (live || state.manual) { e.preventDefault(); e.stopPropagation(); }
}

// ---------- the pen comes and goes ----------

function penSeen(ms) {
    clearTimeout(penTimer);
    penTimer = setTimeout(() => setPenPresent(false), ms);
    if (!state.penPresent) setPenPresent(true);
}

// The pen reports that it left: soon gone, unless it comes back at once.
function penLeft() {
    if (!state.penPresent) return;
    clearTimeout(penTimer);
    penTimer = setTimeout(() => setPenPresent(false), PEN_LEAVE_MS);
}

function setPenPresent(on) {
    if (state.penPresent === on) return;
    state.penPresent = on;
    if (!on) clearTimeout(penTimer);
    syncUI();
}

// ---------- the controls ----------

const rows = new Set();   // every container holding a tool row (menu, floating bar)

function iconButton(cls, icon, labelKey) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.dataset.icon = icon;
    b.setAttribute("aria-label", t(labelKey));
    b.title = t(labelKey);
    return b;
}

function buildRow(container) {
    container.replaceChildren();
    const tools = document.createElement("div");
    tools.className = "pen-tools";
    tools.setAttribute("role", "radiogroup");
    for (const tool of TOOLS) {
        const b = iconButton("pen-tool", tool, `pen.${tool}`);
        b.dataset.tool = tool;
        b.setAttribute("role", "radio");
        b.addEventListener("click", () => setTool(tool));
        tools.appendChild(b);
    }
    const colors = document.createElement("div");
    colors.className = "pen-colors";
    colors.setAttribute("role", "radiogroup");
    PALETTE.forEach((c, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pen-color";
        b.dataset.color = i;
        b.setAttribute("role", "radio");
        b.setAttribute("aria-label", t(`pen.color.${c.id}`));
        b.title = t(`pen.color.${c.id}`);
        if (c.css) b.style.setProperty("--c", c.css);
        else b.classList.add("pen-color-ink");
        b.addEventListener("click", () => setColor(i));
        colors.appendChild(b);
    });
    container.append(tools, colors);
    injectIcons(container);
    rows.add(container);
}

function setTool(tool) {
    state.tool = tool;
    saveSettings();
    syncUI();
}

function setColor(i) {
    if (state.tool === "eraser") state.tool = "pen";
    state.colors[state.tool] = i;
    saveSettings();
    syncUI();
}

export function setManual(on) {
    state.manual = on;
    if (!on) cancelLive();
    syncUI();
}

function syncUI() {
    const drawing = isDrawing();
    document.body.classList.toggle("sketching", drawing);
    document.body.classList.toggle("sketching-manual", state.manual);
    for (const row of rows) {
        for (const b of row.querySelectorAll(".pen-tool")) {
            const on = b.dataset.tool === state.tool;
            b.classList.toggle("active", on);
            b.setAttribute("aria-checked", String(on));
        }
        const colorOf = state.colors[state.tool];
        row.classList.toggle("eraser", state.tool === "eraser");
        for (const b of row.querySelectorAll(".pen-color")) {
            const on = state.tool !== "eraser" && Number(b.dataset.color) === colorOf;
            b.classList.toggle("active", on);
            b.setAttribute("aria-checked", String(on));
        }
    }
    const toggle = document.getElementById("btn-pen-toggle");
    toggle?.classList.toggle("active", state.manual);
    toggle?.setAttribute("aria-pressed", String(state.manual));
    const bar = document.getElementById("pen-bar");
    if (bar) {
        bar.hidden = !drawing;
        bar.querySelector("#btn-pen-done").hidden = !state.manual;
        bar.querySelector("#btn-pen-undo").disabled = undoStack.length === 0;
    }
}

let toastTimer = null;
function showToast(text) {
    const el = document.getElementById("sketch-toast");
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

// The pager has moved to another page: undo belongs to the page it was made on.
export function pageChanged() {
    cancelLive();
    undoStack = [];
    syncUI();
}

export function initSketch({ outputEl, onChange }) {
    output = outputEl;
    onChangeHook = onChange || (() => {});
    loadSettings();

    buildRow(document.getElementById("menu-pen-row"));
    buildRow(document.getElementById("pen-bar-row"));
    injectIcons(document.getElementById("pen-bar"));

    document.getElementById("btn-pen-toggle").addEventListener("click", () => setManual(!state.manual));
    document.getElementById("btn-pen-done").addEventListener("click", () => setManual(false));
    document.getElementById("btn-pen-undo").addEventListener("click", undo);

    output.addEventListener("pointerdown", onPointerDown, { capture: true });
    window.addEventListener("pointermove", onPointerMove, { capture: true });
    window.addEventListener("pointerup", e => endStroke(e, false), { capture: true });
    window.addEventListener("pointercancel", e => endStroke(e, true), { capture: true });
    output.addEventListener("click", onClickCapture, { capture: true });
    output.addEventListener("contextmenu", onContextMenu, { capture: true });
    for (const type of ["touchstart", "touchend", "touchcancel"]) {
        window.addEventListener(type, swallowTouch, { capture: true, passive: true });
    }

    // the pen near the screen (hover) counts as present, and leaving ends it
    document.addEventListener("pointerover", e => { if (e.pointerType === "pen") penSeen(PEN_IDLE_MS); }, true);
    document.addEventListener("pointerout", e => {
        if (e.pointerType === "pen" && !e.relatedTarget && !live) penLeft();
    }, true);
    document.addEventListener("pointerleave", e => {
        if (e.pointerType === "pen" && !live) penLeft();
    }, true);

    // redraw sharply once a pinch or a ctrl+wheel zoom has settled
    output.addEventListener("touchend", zoomMaybeChanged, { passive: true });
    output.addEventListener("wheel", zoomMaybeChanged, { passive: true });

    // ink follows the theme
    new MutationObserver(queueRepaint).observe(document.body, { attributes: true, attributeFilter: ["class"] });

    syncUI();
}
