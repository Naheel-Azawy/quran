// Pinch zoom for one area (the reader), done here instead of by the browser.
// No dependencies; the host passes what it needs:
//
//   new PinchZoom({
//       area,                  // element that receives the touches; clips the zoomed content
//       getTarget,             // () => the element to scale (the visible page), or null
//       canStart,              // () => bool, false while the content is moving (optional)
//       onGestureStart,        // () => void, called when a pinch starts so that a swipe
//                              //   already begun with the first finger can be dropped
//       minScale = 1, maxScale = 4,
//   })
//
// Two fingers scale and move the content so that the point between them stays
// under them. When zoomed, one finger moves the content. Touches that the zoom
// handles are stopped before they reach other handlers (page swipe, sheet
// swipe), which is why the listeners are registered in the capture phase. At
// scale 1 a single finger is left alone. Releasing near scale 1 snaps back to
// 1, which gives the swipes back. Ctrl + wheel (a trackpad pinch) zooms the
// same way; the wheel alone moves a zoomed page. Escape resets.
//
// The host must also turn the browser's own zoom off (viewport meta, and
// touch-action: none on `area`); PinchZoom.blockBrowserGestures() covers the
// iOS gesture events.

export default class PinchZoom {
    constructor(opts) {
        const {
            area, getTarget,
            canStart = () => true,
            onGestureStart = () => {},
            minScale = 1, maxScale = 4,
        } = opts;
        this.area = area;
        this.getTarget = getTarget;
        this.canStart = canStart;
        this.onGestureStart = onGestureStart;
        this.minScale = minScale;
        this.maxScale = maxScale;

        this.s = 1; this.tx = 0; this.ty = 0;
        this.cell = null;          // element the transform is on
        this.mode = null;          // null | "pinch" | "pan"
        this.moved = false;        // a gesture moved: swallow the click that may follow
        this.swallowUntil = 0;

        const on = (type, fn, o) => area.addEventListener(type, fn, o);
        on("touchstart",  e => this._start(e),  { capture: true, passive: false });
        on("touchmove",   e => this._move(e),   { capture: true, passive: false });
        on("touchend",    e => this._end(e),    { capture: true });
        on("touchcancel", e => this._end(e),    { capture: true });
        on("wheel",       e => this._wheel(e),  { passive: false });
        on("click",       e => this._click(e),  { capture: true });
        this._onKey = e => { if (e.key === "Escape" && this.s > 1) this.reset(); };
        window.addEventListener("keydown", this._onKey);
        this._onResize = () => this.reset();
        window.addEventListener("resize", this._onResize);
    }

    get zoomed() { return this.s > 1; }

    reset() {
        this.s = 1; this.tx = 0; this.ty = 0;
        this.mode = null;
        if (this.cell) {
            this.cell.style.transform = "";
            this.cell.style.transformOrigin = "";
            this.cell.style.zIndex = "";
            this.cell = null;
        }
    }

    destroy() {
        this.reset();
        window.removeEventListener("keydown", this._onKey);
        window.removeEventListener("resize", this._onResize);
    }

    // iOS reports a pinch as gesture events, and acts on them unless told not to.
    static blockBrowserGestures() {
        for (const t of ["gesturestart", "gesturechange", "gestureend"]) {
            document.addEventListener(t, e => e.preventDefault());
        }
    }

    // ---------- touch ----------

    // The page may have been replaced since the last gesture (turned, or
    // rebuilt after a setting changed): start over on the new one.
    _fresh() {
        const target = this.getTarget();
        if (this.cell && this.cell !== target) this.reset();
        return target;
    }

    _rect() { return this.area.getBoundingClientRect(); }

    _start(e) {
        const n = e.touches.length;
        if (n === 2) {
            const target = this._fresh();
            if (!target || !this.canStart()) return;
            this.onGestureStart();
            this._beginPinch(e.touches);
            this.moved = true;
            this._stop(e);
        } else if (n === 1) {
            this._fresh();
            if (this.s <= 1) return;
            this._beginPan(e.touches[0]);
            this._stop(e, false);   // a tap still has to reach the page
        }
    }

    _move(e) {
        if (!this.mode) return;
        if (this.mode === "pinch") {
            if (e.touches.length < 2) { this._beginPan(e.touches[0]); this.moved = true; }
            else { this._pinchTo(e.touches); this._stop(e); return; }
        }
        // pan
        const t = e.touches[0];
        const dx = t.clientX - this.px, dy = t.clientY - this.py;
        if (!this.moved && Math.hypot(dx, dy) < 6) { this._stop(e, false); return; }
        this.moved = true;
        this.tx = this.tx0 + dx;
        this.ty = this.ty0 + dy;
        this._apply();
        this._stop(e);
    }

    _end(e) {
        if (!this.mode) return;
        if (e.touches.length === 1 && this.mode === "pinch") {
            this._beginPan(e.touches[0]);   // one finger is left: carry on as a pan
            return;
        }
        if (e.touches.length > 0) return;
        this.mode = null;
        if (this.s < 1.02) this.reset();
        if (this.moved) this.swallowUntil = performance.now() + 400;
        this.moved = false;
    }

    _click(e) {
        if (performance.now() < this.swallowUntil) { e.stopPropagation(); e.preventDefault(); }
    }

    _stop(e, prevent = true) {
        e.stopPropagation();
        if (prevent && e.cancelable) e.preventDefault();
    }

    // ---------- gesture math ----------

    _beginPinch(touches) {
        const [a, b] = touches;
        const r = this._rect();
        this.mode = "pinch";
        this.cell = this.getTarget();
        this.cell.style.transformOrigin = "0 0";
        this.cell.style.zIndex = "1";
        this.d0 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
        this.s0 = this.s;
        const mx = (a.clientX + b.clientX) / 2 - r.left;
        const my = (a.clientY + b.clientY) / 2 - r.top;
        // the content point under the fingers, in unscaled cell coordinates
        this.cx = (mx - this.tx) / this.s;
        this.cy = (my - this.ty) / this.s;
    }

    _pinchTo(touches) {
        const [a, b] = touches;
        const r = this._rect();
        const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        this.s = Math.max(this.minScale, Math.min(this.maxScale, this.s0 * d / this.d0));
        const mx = (a.clientX + b.clientX) / 2 - r.left;
        const my = (a.clientY + b.clientY) / 2 - r.top;
        this.tx = mx - this.cx * this.s;
        this.ty = my - this.cy * this.s;
        this._apply();
    }

    _beginPan(t) {
        this.mode = "pan";
        this.px = t.clientX; this.py = t.clientY;
        this.tx0 = this.tx; this.ty0 = this.ty;
    }

    // Keeps the scaled content covering the area (centered if it is smaller).
    _clamp() {
        const c = this.cell;
        const W = this.area.clientWidth, H = this.area.clientHeight;
        const sw = c.offsetWidth * this.s, sh = c.offsetHeight * this.s;
        this.tx = sw <= W ? (W - sw) / 2 : Math.min(0, Math.max(W - sw, this.tx));
        this.ty = sh <= H ? (H - sh) / 2 : Math.min(0, Math.max(H - sh, this.ty));
    }

    _apply() {
        if (!this.cell) return;
        this._clamp();
        this.cell.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.s})`;
    }

    // ---------- wheel ----------

    _wheel(e) {
        const zoomGesture = e.ctrlKey;          // a trackpad pinch arrives as ctrl + wheel
        if (!zoomGesture && this.s <= 1) return;
        const target = this._fresh();
        if (!target) return;
        e.preventDefault();
        if (!this.cell) {
            this.cell = target;
            target.style.transformOrigin = "0 0";
            target.style.zIndex = "1";
        }
        if (zoomGesture) {
            const r = this._rect();
            const mx = e.clientX - r.left, my = e.clientY - r.top;
            const cx = (mx - this.tx) / this.s, cy = (my - this.ty) / this.s;
            this.s = Math.max(this.minScale, Math.min(this.maxScale, this.s * Math.exp(-e.deltaY * 0.01)));
            this.tx = mx - cx * this.s;
            this.ty = my - cy * this.s;
        } else {
            this.tx -= e.deltaX;
            this.ty -= e.deltaY;
        }
        if (this.s < 1.02) { this.reset(); return; }
        this._apply();
    }
}
