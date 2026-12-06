// First-run tips: three short lines saying how the page is operated. Shown
// once (per browser profile) and again from Settings > How to use. It is a
// plain overlay, not a panel, so it takes no history entry.

import { storage } from "../lib/native-bridge.js";
import { t } from "./strings.js";
import { sheetMode } from "./sheet.js";

const SEEN_KEY = "quran-tips-seen";

const el = () => document.getElementById("tips");

export function isTipsOpen() {
    const e = el();
    return !!e && !e.hidden;
}

function fillText() {
    // touch and mouse users operate the page differently, so say the right thing
    const touch = window.matchMedia("(pointer: coarse)").matches;
    document.getElementById("tips-swipe").textContent =
        t(touch ? "tips.swipeTouch" : "tips.swipeMouse");
    document.getElementById("tips-menu").textContent =
        t(sheetMode.matches ? "tips.menuTouch" : "tips.menuMouse");
}

export function showTips() {
    fillText();
    el().hidden = false;
    document.getElementById("tips-ok").focus({ preventScroll: true });
}

export function hideTips() {
    el().hidden = true;
    storage.setItem(SEEN_KEY, "1");
}

export function initTips() {
    document.getElementById("tips-ok").addEventListener("click", hideTips);
    el().addEventListener("click", e => { if (e.target === el()) hideTips(); });
    window.addEventListener("keydown", e => {
        if (isTipsOpen() && (e.key === "Escape" || e.key === "Enter")) {
            e.preventDefault();
            hideTips();
        }
    });
    if (!storage.getItem(SEEN_KEY)) showTips();
}
