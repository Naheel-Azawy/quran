export default class ViewPager {
    constructor(opts) {
        const {
            parent,
            pageRenderer,
            onChange        = () => {},
            totalPages      = Infinity,
            initPage        = 0,
            transitionSpeed = 200,
            pagesPerView    = 1,
            // Arrow keys. Off by default so a page can host several pagers.
            keyboard        = false,
            // Called on every key; return true to ignore it (open dialog, focused input...).
            keyboardGuard   = () => false,
            // page (zero-based) -> string, or { title, subtitle }: what the cover
            // shows while a key is held, see _step().
            scrubLabel      = page => String(page + 1),
        } = opts;

        if (!parent)       throw Error("parent must be set");
        if (!pageRenderer) throw Error("pageRenderer must be set");

        // Consts
        this.parent          = parent;
        this.renderPageUser  = pageRenderer;
        this.onChange        = onChange;
        this.totalPages      = totalPages;
        this.transitionSpeed = transitionSpeed;
        this.threshold       = 50; // swipe sensitivity
        this.rtl = document.defaultView
            .getComputedStyle(parent, null)
            .getPropertyValue("direction") == "rtl";

        // Paging is always done in units of "groups" -- a group is one
        // slide of the pager and holds `pagesPerView` real pages side by
        // side (book/spread mode) or just 1 (the normal, single-page
        // mode). Everything below (dragging, preloading neighbours,
        // cleanup) operates on group indices; only the public API
        // (goto/onChange) still talks in absolute page numbers, so
        // callers never need to know which mode is active.
        this.pagesPerView = Math.max(1, pagesPerView);
        this.totalGroups  = this._groupCount();
        this.currentGroup = this._groupOf(initPage);
        this.currentPage  = this.currentGroup * this.pagesPerView;

        // Vars
        this.renderedPages = {}; // keyed by group index, not page number
        this.startX        = 0;
        this.startI        = null;
        this.isDragging    = false;
        this.locked        = false;
        this.deltaX        = 0;
        this.basic         = false;
        this.lastChange    = Date.now();
        this.lastDir       = 1;
        this.pitch         = 0;

        // Fast key steps: see _step().
        this.scrubLabel    = scrubLabel;
        this.scrubTarget   = null;   // page the cover shows; null when not scrubbing
        this.scrubLastStep = 0;
        this.scrubTimer    = null;
        this.scrubCover    = null;

        this.container = document.createElement("div");
        this.container.className = "vp-container";
        this.parent.appendChild(this.container);
        this.container.style.width = this.container.style.height = "100%";
        this.container.style.display = "flex";
        this.parent.style.overflowX = "hidden";

        this.container.addEventListener("touchstart", (e) => {
            if (this.basic) return;
            this._touchStart(e);
        });

        this.container.addEventListener("touchmove", (e) => {
            if (this.basic) return;
            this._touchMove(e);
        }, { passive: false });

        this.container.addEventListener("touchend", () => {
            if (this.basic) return;
            this._touchEnd();
        });

        if (keyboard) {
            this._onKeyDown = e => {
                if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
                if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                if (keyboardGuard(e)) return;
                // in a right-to-left pager the next page is on the left
                const toRight = e.key === "ArrowRight";
                this._step(toRight === this.rtl ? -1 : +1, e.repeat);
            };
            // releasing the key shows the page without waiting for the timer
            this._onKeyUp = e => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") this._scrubCommit();
            };
            window.addEventListener("keydown", this._onKeyDown);
            window.addEventListener("keyup", this._onKeyUp);
        }

        this._updatePager();
        this.onChange(this.currentPage, this._navState());
    }

    // ---------- fast key steps ----------

    // Holding an arrow key repeats it every 30 ms or so, faster than a page
    // can be built and slid in; building each one made the pager stutter and
    // restart its animation. A single press turns the page as usual. A held
    // key, or a press within SCRUB_FAST_MS of the previous one, instead leaves
    // the pager alone and shows a cover with the target page's label over it.
    // The page is built once, on key release or SCRUB_SETTLE_MS after the last
    // step. dir: +1 towards the next page, -1 towards the previous one.
    _step(dir, repeat = false) {
        const now  = performance.now();
        const fast = this.scrubTarget !== null || repeat ||
                     now - this.scrubLastStep < ViewPager.SCRUB_FAST_MS;
        this.scrubLastStep = now;
        if (!fast) {
            if (dir > 0) this.next(); else this.prev();
            return;
        }
        if (this.isDragging) return;
        if (this.scrubTarget === null) this.scrubTarget = this.currentPage;
        const last = this.totalPages - 1;
        this.scrubTarget = Math.max(0, Math.min(last, this.scrubTarget + dir * this.pagesPerView));
        this._scrubShow();
        clearTimeout(this.scrubTimer);
        this.scrubTimer = setTimeout(() => this._scrubCommit(), ViewPager.SCRUB_SETTLE_MS);
    }

    _scrubShow() {
        if (!this.scrubCover) this._scrubBuild();
        const r  = this.parent.getBoundingClientRect();
        const cs = getComputedStyle(this.parent);
        const el = this.scrubCover;
        Object.assign(el.style, {
            left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px",
            fontFamily: cs.fontFamily,
        });
        let label = this.scrubLabel(this.scrubTarget);
        if (typeof label === "string") label = { title: label };
        el.firstChild.textContent = label.title || "";
        el.lastChild.textContent  = label.subtitle || "";
        el.hidden = false;
    }

    _scrubBuild() {
        if (!ViewPager._styled) {
            const st = document.createElement("style");
            // Colors come from --vp-scrub-bg / -fg / -accent when the page sets them.
            st.textContent = `
.vp-scrub { position: fixed; z-index: 5; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: .3em; pointer-events: none;
    background: var(--vp-scrub-bg, Canvas); color: var(--vp-scrub-fg, CanvasText); }
.vp-scrub[hidden] { display: none; }
.vp-scrub-title { font-size: 4.5em; line-height: 1.2; }
.vp-scrub-subtitle { font-size: 1.6em; color: var(--vp-scrub-accent, var(--vp-scrub-fg, CanvasText)); }`;
            document.head.append(st);
            ViewPager._styled = true;
        }
        const el = document.createElement("div");
        el.className = "vp-scrub";
        el.hidden = true;
        el.setAttribute("aria-hidden", "true");
        const title = document.createElement("div");
        const sub   = document.createElement("div");
        title.className = "vp-scrub-title";
        sub.className   = "vp-scrub-subtitle";
        el.append(title, sub);
        document.body.append(el);
        this.scrubCover = el;
    }

    _scrubCommit() {
        clearTimeout(this.scrubTimer);
        this.scrubTimer = null;
        if (this.scrubTarget === null) return;
        const page = this.scrubTarget;
        this.scrubTarget = null;
        this.scrubCover.hidden = true;
        this.goto(page);
    }

    // Removes what the constructor put on the window and the body.
    destroy() {
        this._cancelSettle();
        clearTimeout(this.scrubTimer);
        if (this._onKeyDown) window.removeEventListener("keydown", this._onKeyDown);
        if (this._onKeyUp)   window.removeEventListener("keyup", this._onKeyUp);
        if (this.scrubCover) this.scrubCover.remove();
        this.container.remove();
    }

    // ---------- page/group index helpers ----------

    _groupOf(page) {
        return Math.floor(page / this.pagesPerView);
    }

    _groupCount() {
        return this.totalPages === Infinity
            ? Infinity
            : Math.ceil(this.totalPages / this.pagesPerView);
    }

    // Real (absolute) page numbers making up group g, in ascending
    // (reading) order; the last group may be short a page if totalPages
    // isn't a multiple of pagesPerView.
    _groupPages(g) {
        const start = g * this.pagesPerView;
        const pages = [];
        for (let k = 0; k < this.pagesPerView; ++k) {
            const p = start + k;
            if (this.totalPages !== Infinity && p >= this.totalPages) break;
            pages.push(p);
        }
        return pages;
    }

    _navState() {
        return {
            hasPrev: this.currentGroup > 0,
            hasNext: this.currentGroup < this.totalGroups - 1,
        };
    }

    // Whether `page` is part of the group/spread currently on screen --
    // in book mode that's true for both the right and left page, not just
    // the group's anchor (first) page.
    isVisible(page) {
        return this._groupOf(page) === this.currentGroup;
    }

    // ---------- touch ----------

    _touchStart(e) {
        if (e.touches.length > 1 || e.target.id == "num") return;
        // A swipe may begin while the previous slide is still settling: pick
        // the container up where it currently is instead of ignoring the
        // touch, which is what used to feel like a pause on fast swiping.
        this._cancelSettle();
        this.pitch = this._pitch();
        this.container.style.transition = "none";
        this._translateToPx(this._currentTx()); // freeze a running slide
        this._ensureNeighbours();
        this.startX = e.touches[0].clientX;
        this.startY = e.touches[0].clientY;
        this.axis   = null;
        this.startI = this._translateIndex();
        this.baseDelta = this._residual(this.startI);
        this.deltaX = this.baseDelta;
        this.samples = [[performance.now(), this.startX]];
        this.isDragging = true;
        this.container.style.transition = "none";
        this._translateToDelta(this.startI, this.deltaX);
    }

    _touchMove(e) {
        if (!this.isDragging) return;
        if (e.touches.length > 1) {
            this._touchEnd();
            return;
        }
        const x  = e.touches[0].clientX;
        const dx = x - this.startX;
        const dy = e.touches[0].clientY - this.startY;
        // Decide the gesture axis once. A vertical gesture belongs to the
        // sheet (sheet-gesture.js); the pager lets go and settles back.
        if (this.axis === null) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
            this.axis = Math.abs(dy) > Math.abs(dx) ? "y" : "x";
            if (this.axis === "y") {
                this.isDragging = false;
                this._settleBack();
                return;
            }
        }
        // This swipe is ours. Chrome counts a touch that moved without being
        // cancelled as a scroll, and treats the next tap, up to about a second
        // later, as the finger stopping that scroll: no click is sent. Taking
        // the move over is what keeps that tap a tap.
        if (e.cancelable) e.preventDefault();
        this.deltaX = this.baseDelta + (this.rtl ? dx : -dx);
        const now = performance.now();
        this.samples.push([now, x]);
        while (this.samples.length > 2 && now - this.samples[0][0] > 100) this.samples.shift();
        this._translateToDelta(this.startI, this.deltaX);
    }

    _touchEnd() {
        if (!this.isDragging) return;
        this.isDragging = false;

        // Finger displacement and velocity, signed so that positive means
        // "towards the next page" (rtl: finger right, ltr: finger left).
        const dx = this.rtl ? this.deltaX - this.baseDelta : this.baseDelta - this.deltaX;
        let vx = 0;
        const sm = this.samples;
        if (sm.length > 1) {
            const dt = sm[sm.length - 1][0] - sm[0][0];
            if (dt > 0) vx = (sm[sm.length - 1][1] - sm[0][1]) / dt;
        }
        const adv  = dx;
        const vadv = this.rtl ? vx : -vx;
        // a quick flick counts even when it is short
        let diff = 0;
        if ((adv > this.threshold || (vadv > 0.4 && adv > 12)) &&
            this.currentGroup < this.totalGroups - 1) diff = +1;
        else if ((adv < -this.threshold || (vadv < -0.4 && adv < -12)) &&
            this.currentGroup > 0) diff = -1;
        if (diff) this.lastDir = diff;

        const pageBak = this.currentPage;
        this.currentGroup += diff;
        this.currentPage   = this.currentGroup * this.pagesPerView;
        this._ensureNeighbours();      // normally a no-op

        requestAnimationFrame(() => {
            this._startSettle(true);
            if (pageBak != this.currentPage) {
                this.onChange(this.currentPage, this._navState());
            }
        });
    }

    // Offset (in the same units as deltaX) between where the container is
    // drawn right now and where it rests for index i.
    _residual(i) {
        const m = this.pitch || this._pitch();
        const cur = this._currentTx();
        const rest = (this.rtl ? 1 : -1) * i * m;
        return (this.rtl ? 1 : -1) * (cur - rest);
    }

    _currentTx() {
        const t = getComputedStyle(this.container).transform;
        if (!t || t === "none") return 0;
        const mt = new DOMMatrixReadOnly(t);
        return mt.m41;
    }

    // ---------- rendering and settling ----------

    // Lay out the current group (synchronously, it is about to be seen),
    // then slide to it. Neighbours are built later, when the browser is
    // idle, so no render ever lands in the middle of a swipe animation.
    _updatePager(animate = true) {
        if (this.basic) {
            this._renderGroup(this.currentGroup);
            return;
        }
        const had = !!this.renderedPages[this.currentGroup];
        this._renderGroup(this.currentGroup);
        this._startSettle(animate && had);
    }

    _startSettle(animate) {
        this.locked = true;
        this._cancelSettle(true);
        this._translateToIndex(this._translateIndex(), animate);
        this._settleTimer = setTimeout(() => this._settle(),
            animate ? this.transitionSpeed + 10 : 0);
    }

    _cancelSettle(keepLock = false) {
        clearTimeout(this._settleTimer);
        this._settleTimer = null;
        if (this._idleCancel) { this._idleCancel(); this._idleCancel = null; }
        if (!keepLock) this.locked = false;
    }

    // The transition is over: drop groups that are no longer adjacent, put
    // the container at rest and queue the missing neighbours.
    _settle() {
        this._settleTimer = null;
        const keep = new Set([this.currentGroup - 1, this.currentGroup, this.currentGroup + 1]);
        for (const g of Object.keys(this.renderedPages)) {
            if (!keep.has(Number(g))) {
                this.renderedPages[g].remove();
                delete this.renderedPages[g];
            }
        }
        this._translateToIndex(this._translateIndex(), false);
        this.locked = false;
        this._scheduleFill();
    }

    // Gesture was vertical: go back to rest without touching anything else.
    _settleBack() {
        this._translateToIndex(this._translateIndex(), true);
        this._cancelSettle();
        this._settleTimer = setTimeout(() => this._settle(), this.transitionSpeed + 10);
        this.locked = true;
    }

    _missingNeighbours() {
        const out = [];
        const dir = this.lastDir || 1;
        for (const g of [this.currentGroup + dir, this.currentGroup - dir]) {
            if (g >= 0 && g < this.totalGroups && !this.renderedPages[g]) out.push(g);
        }
        return out;
    }

    // Build one missing neighbour per idle slice (the likelier direction
    // first), so no single task is longer than one page render.
    _scheduleFill() {
        if (this.basic || this._idleCancel) return;
        if (!this._missingNeighbours().length) return;
        const run = () => {
            this._idleCancel = null;
            if (this.isDragging || this.locked) return; // settle/touchend reschedules
            const [g] = this._missingNeighbours();
            if (g === undefined) return;
            this._insertAndKeepPlace(g);
            this._scheduleFill();
        };
        if (window.requestIdleCallback) {
            const h = requestIdleCallback(run, { timeout: 400 });
            this._idleCancel = () => cancelIdleCallback(h);
        } else {
            const h = setTimeout(run, 40);
            this._idleCancel = () => clearTimeout(h);
        }
    }

    // Renders group g and compensates the index shift when it lands before
    // the visible cell, so nothing moves on screen.
    _insertAndKeepPlace(g) {
        if (this.basic) return;
        const wasHere = this.renderedPages[this.currentGroup];
        const tx     = wasHere ? this._currentTx() : 0;
        const before = wasHere ? this._translateIndex() : 0;
        this._renderGroup(g);
        if (!wasHere) return;
        const di = this._translateIndex() - before;
        if (di) {
            const m = this.pitch || this._pitch();
            this.container.style.transition = "none";
            this._translateToPx(tx + (this.rtl ? 1 : -1) * di * m);
        }
    }

    // Make sure both neighbours exist right now (before a drag starts).
    _ensureNeighbours() {
        if (this.basic) return;
        for (const g of this._missingNeighbours()) this._insertAndKeepPlace(g);
    }

    // Builds one slide: a lone page in normal mode, or a flex row holding
    // `pagesPerView` pages (in ascending/reading order) in book mode. The
    // slide inherits the pager's own RTL direction, so the first (lowest-
    // numbered, earliest-read) page naturally lands on the right and
    // later pages continue to its left -- exactly how an open Mushaf
    // reads, with no extra bookkeeping needed here.
    _buildSlide(group) {
        const pages = this._groupPages(group);
        if (this.pagesPerView === 1) {
            return this.renderPageUser(pages[0]);
        }
        const slide = document.createElement("div");
        slide.className = "vp-slide";
        for (const p of pages) {
            slide.appendChild(this.renderPageUser(p));
        }
        return slide;
    }

    // One cell per group: it carries the gap and the divider line that show
    // between two groups while swiping (.vp-cell in style.css). At rest the
    // gap lies outside the visible area.
    _buildCell(group) {
        const cell = document.createElement("div");
        cell.className = "vp-cell";
        cell.dataset.group = String(group);
        cell.appendChild(this._buildSlide(group));
        return cell;
    }

    _renderGroup(group) {
        if (this.basic) {
            const cell = this._buildCell(group);
            this.container.innerHTML = "";
            this.container.appendChild(cell);
            return;
        }
        if (this.renderedPages[group]) return;
        const cell = this._buildCell(group);
        // keep the DOM in group order so a cell's index is its position
        let before = null;
        for (const el of this.container.children) {
            if (Number(el.dataset.group) > group) { before = el; break; }
        }
        this.container.insertBefore(cell, before);
        this.renderedPages[group] = cell;
    }

    // Distance between the same edge of two neighbouring cells: the visible
    // width plus the gap (the cells' horizontal margins, from CSS).
    _pitch() {
        const w = this.container.getBoundingClientRect().width;
        const cell = this.container.firstElementChild;
        if (!cell) return w;
        const cs = getComputedStyle(cell);
        return w + (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0);
    }

    _translateToPx(offset) {
        this.container.style.transform = `translateX(${offset}px)`;
    }

    _translateToIndex(i, animate) {
        if (this.basic) return;
        if (animate) {
            this.container.style.transition = `transform ${this.transitionSpeed}ms ease`;
        } else {
            this.container.style.transition = "none";
        }
        let offset = i * this._pitch();
        if (!this.rtl) offset *= -1;
        this._translateToPx(offset);
    }

    _translateToDelta(i, deltaX) {
        if (this.basic) return;
        const m = this.pitch || this._pitch(); // cached at touchstart: no layout per move
        if      (deltaX >  m) deltaX =  m;
        else if (deltaX < -m) deltaX = -m;
        let offset = i * m + deltaX;
        if (!this.rtl) offset *= -1;
        this._translateToPx(offset);
    }

    // Position of the current group's cell among the container's children.
    _translateIndex() {
        if (this.basic) return 0;
        const cell = this.renderedPages[this.currentGroup];
        const i = cell ? Array.prototype.indexOf.call(this.container.children, cell) : 0;
        return i < 0 ? 0 : i;
    }

    // The element of the slide on screen, or undefined.
    currentCell() {
        return this.renderedPages[this.currentGroup];
    }

    // Drops a swipe that has begun, for a gesture that takes the touches over
    // (a pinch). Whatever the finger moved so far slides back.
    cancelSwipe() {
        if (!this.isDragging) return;
        this.isDragging = false;
        this._settleBack();
    }

    next() {
        this._gotoGroup(this.currentGroup + 1);
    }

    prev() {
        this._gotoGroup(this.currentGroup - 1);
    }

    // Public API stays page-based: callers pass/receive absolute page
    // numbers and never need to know the current pagesPerView.
    goto(page) {
        page = Number(page);
        if (page < 0 || page >= this.totalPages) return;
        this._gotoGroup(this._groupOf(page));
    }

    _gotoGroup(group) {
        if (group == this.currentGroup ||
            group < 0 || group >= this.totalGroups) {
            return;
        }
        if (this.isDragging) return;
        this._cancelSettle();
        this.pitch = 0;
        const adjacent = Math.abs(group - this.currentGroup) === 1;
        this.lastDir = group > this.currentGroup ? 1 : -1;
        if (adjacent && !this.basic) {
            // keep the old slide where it is while the target is inserted
            this._insertAndKeepPlace(group);
        }
        this.currentGroup = group;
        this.currentPage  = group * this.pagesPerView;
        this._updatePager(true);
        this.onChange(this.currentPage, this._navState());
        this.lastChange = Date.now();
    }

    reload() {
        this._cancelSettle();
        this.pitch = 0;
        this.renderedPages = {};
        this.container.innerHTML = "";
        this._updatePager(false);
    }

    // Switches between normal (1 page) and book/spread (N pages) mode in
    // place, re-anchoring on whatever page was on the right/first side of
    // the current view. Only updates bookkeeping and clears the stale
    // DOM -- callers are expected to follow up with reload() (or resize
    // already does its own reload() right after, so a resize-triggered
    // mode switch doesn't render twice).
    setPagesPerView(n) {
        n = Math.max(1, n);
        if (n === this.pagesPerView) return;
        const anchorPage = this.currentPage;
        this.pagesPerView = n;
        this.totalGroups  = this._groupCount();
        this.currentGroup = this._groupOf(anchorPage);
        this.currentPage  = this.currentGroup * this.pagesPerView;
        for (const g in this.renderedPages) delete this.renderedPages[g];
        this.container.innerHTML = "";
        this.onChange(this.currentPage, this._navState());
    }

    static example() {
        return new ViewPager({
            parent:       document.getElementById("con"),
            initPage:     0,
            totalPages:   Infinity,
            onChange:     index => document.getElementById("num").value = index,
            pageRenderer: index => {
                const page = document.createElement("div");
                page.className = "page";
                page.innerText = `Page #${index} ${Date()}`;
                return page;
            }
        });
    }
}

ViewPager.SCRUB_FAST_MS   = 200; // a step this soon after the previous one is a fast step
ViewPager.SCRUB_SETTLE_MS = 250; // quiet time after the last fast step before the page is built
