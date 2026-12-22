// All the small chrome icons (nav arrows, close buttons, menu glyphs,
// audio transport, etc.) live here instead of as inline <svg> in
// index.html. Each entry is looked up by the data-icon attribute of the
// element it belongs to and injected as innerHTML by injectIcons().
//
// A couple of icons need more than one visual state in the same button
// (e.g. play/pause): those entries simply contain two sibling <svg>s,
// distinguished by class, and the existing CSS (.icon-play/.icon-pause)
// takes care of showing only the right one.

export const ICONS = {
    // chevron pointing "back" (mirrored via CSS where it needs to point
    // forward, see .nav-prev svg in style.css)
    "chevron-back": `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <polyline points="15,5 8,12 15,19" fill="none" stroke="currentColor"
                  stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,

    "chevron-down": `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <polyline points="7,9 12,14 17,9" fill="none" stroke="currentColor"
                  stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,

    close: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <line x1="5" y1="5" x2="19" y2="19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <line x1="19" y1="5" x2="5" y2="19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`,

    dots: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <circle cx="5"  cy="12" r="2" fill="currentColor"/>
        <circle cx="12" cy="12" r="2" fill="currentColor"/>
        <circle cx="19" cy="12" r="2" fill="currentColor"/>
    </svg>`,

    plus: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <line x1="12" y1="5" x2="12" y2="19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <line x1="5" y1="12" x2="19" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`,

    "menu-index": `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <line x1="4" y1="6"  x2="20" y2="6"  stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <line x1="4" y1="18" x2="14" y2="18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`,

    "menu-page": `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <rect x="5" y="3" width="14" height="18" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/>
        <line x1="9" y1="8"  x2="15" y2="8"  stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="9" y1="12" x2="15" y2="12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="9" y1="16" x2="12" y2="16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
    </svg>`,

    "menu-search": `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="2"/>
        <line x1="15" y1="15" x2="21" y2="21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`,

    "menu-audio": `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M4 15v-3a8 8 0 0 1 16 0v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <rect x="2" y="14" width="5" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/>
        <rect x="17" y="14" width="5" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/>
    </svg>`,

    "menu-tafsir": `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M4 5.5c2.2-1 5-1 7 .3v13.7c-2-1.3-4.8-1.3-7-.3V5.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
        <path d="M20 5.5c-2.2-1-5-1-7 .3v13.7c2-1.3 4.8-1.3 7-.3V5.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
    </svg>`,

    // used both at 20px (menu) and 18px (aya panel) -- see "settings-sm"
    settings: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <line x1="4" y1="7"  x2="20" y2="7"  stroke="currentColor" stroke-width="2"/>
        <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="2"/>
        <line x1="4" y1="17" x2="20" y2="17" stroke="currentColor" stroke-width="2"/>
        <circle cx="8"  cy="7"  r="2" fill="var(--bg)" stroke="currentColor" stroke-width="2"/>
        <circle cx="16" cy="12" r="2" fill="var(--bg)" stroke="currentColor" stroke-width="2"/>
        <circle cx="10" cy="17" r="2" fill="var(--bg)" stroke="currentColor" stroke-width="2"/>
    </svg>`,

    "settings-sm": `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <line x1="4" y1="7"  x2="20" y2="7"  stroke="currentColor" stroke-width="2"/>
        <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="2"/>
        <line x1="4" y1="17" x2="20" y2="17" stroke="currentColor" stroke-width="2"/>
        <circle cx="8"  cy="7"  r="2" fill="var(--bg)" stroke="currentColor" stroke-width="2"/>
        <circle cx="16" cy="12" r="2" fill="var(--bg)" stroke="currentColor" stroke-width="2"/>
        <circle cx="10" cy="17" r="2" fill="var(--bg)" stroke="currentColor" stroke-width="2"/>
    </svg>`,

    "stop-sm": `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <rect x="5" y="5" width="14" height="14" fill="currentColor"/>
    </svg>`,

    stop: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <rect x="5" y="5" width="14" height="14" fill="currentColor"/>
    </svg>`,

    "play-sm": `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <polygon points="6,4 20,12 6,20" fill="currentColor"/>
    </svg>`,

    "play-pause-sm": `<svg class="icon-play" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <polygon points="6,4 20,12 6,20" fill="currentColor"/>
    </svg>
    <svg class="icon-pause" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <rect x="5" y="4" width="5" height="16" fill="currentColor"/>
        <rect x="14" y="4" width="5" height="16" fill="currentColor"/>
    </svg>`,

    "play-pause-lg": `<svg class="icon-play" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <polygon points="6,4 20,12 6,20" fill="currentColor"/>
    </svg>
    <svg class="icon-pause" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <rect x="5" y="4" width="5" height="16" fill="currentColor"/>
        <rect x="14" y="4" width="5" height="16" fill="currentColor"/>
    </svg>`,

    "audio-prev": `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <polyline points="17,5 9,12 17,19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="6" y1="5" x2="6" y2="19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`,

    "audio-next": `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <polyline points="7,5 15,12 7,19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="18" y1="5" x2="18" y2="19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`,

    "menu-bars": `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <line x1="4" y1="7"  x2="20" y2="7"  stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <line x1="4" y1="17" x2="20" y2="17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`,

    copy: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/>
        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="2"/>
    </svg>`,

    locate: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" stroke-width="2"/>
        <line x1="12" y1="2" x2="12" y2="5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <line x1="12" y1="19" x2="12" y2="22" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <line x1="2" y1="12" x2="5" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <line x1="19" y1="12" x2="22" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`,

    "tip-swipe": `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <polyline points="8,8 4,12 8,16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <polyline points="16,8 20,12 16,16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,

    "tip-tap": `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <circle cx="12" cy="12" r="3" fill="currentColor"/>
        <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/>
    </svg>`,

    "tip-menu": `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <line x1="12" y1="20" x2="12" y2="5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <polyline points="7,10 12,5 17,10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    "handle-up": `<svg viewBox="0 0 24 12" width="100%" height="100%" aria-hidden="true">
        <polyline points="3,10 12,2 21,10" fill="none" stroke="currentColor"
                  stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    pen: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M4 20l1-4.5L16 4.5a2.1 2.1 0 0 1 3 3L8.5 19 4 20z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
        <line x1="13.5" y1="7" x2="16.5" y2="10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    </svg>`,
    marker: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M14 4.5l5.5 5.5-7 7H8.5L6 14.5V12z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
        <line x1="3.5" y1="20.5" x2="14.5" y2="20.5" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" opacity=".45"/>
    </svg>`,
    eraser: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M15.5 4.5l4.5 4.5-9 9H6.8L3.5 14.2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
        <line x1="8" y1="9.8" x2="14.2" y2="16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="10" y1="20.5" x2="20.5" y2="20.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    </svg>`,
    undo: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <polyline points="9.5,14 4,9 9.5,4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M4 9h10.5a6 6 0 0 1 0 12H12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    check: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <polyline points="5,12.5 10,17.5 19,7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    scribble: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M3 16c2.5-8 4.5-9 5.5-4.5S11 17 13 11s3.5-6 4.5-1.5S19.5 14 21 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    bookmark: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path class="bm-shape" d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
    </svg>`,
};

// Fills every element carrying a data-icon attribute with its markup.
// Safe to call more than once (e.g. after injecting new panel markup),
// and silently skips unknown names instead of throwing.
export function injectIcons(root = document) {
    for (const el of root.querySelectorAll("[data-icon]")) {
        const svg = ICONS[el.dataset.icon];
        if (svg) el.innerHTML = svg;
    }
}
