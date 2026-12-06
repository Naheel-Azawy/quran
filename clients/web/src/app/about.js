// The about page. Its text lives in about/about.en.txt and about.ar.txt at
// the top of the project (shared with the command line and the terminal
// reader; the format is described in a comment at the top of each file).
// The web build copies them to about/ next to index.html, and this loads
// the one for the interface language when the page is opened.

import { getLanguage, t } from "./strings.js";

// Splits the file into blocks: { kind: "heading" | "para" | "pre", text }.
// Same rules as clients/tty/about.c: # lines are comments, a blank line ends
// a paragraph (its lines are joined), "= " starts a heading, lines indented
// by two spaces are kept as they are (consecutive ones form one block).
export function parseAbout(source) {
    const blocks = [];
    let para = [];
    let blanks = 0;   // blank lines seen since the last indented line
    const flush = () => {
        if (para.length) blocks.push({ kind: "para", text: para.join(" ") });
        para = [];
    };
    for (const line of source.replace(/\r\n/g, "\n").split("\n")) {
        if (line.startsWith("#")) continue;
        if (line === "") {
            flush();
            ++blanks;
        } else if (line.startsWith("= ")) {
            flush();
            blanks = 0;
            const last = blocks[blocks.length - 1];
            if (last && last.kind === "pre") last.open = false;
            blocks.push({ kind: "heading", text: line.slice(2) });
        } else if (line.startsWith("  ")) {
            flush();
            const last = blocks[blocks.length - 1];
            // indented lines, even with blank lines between them, are one notice
            if (last && last.kind === "pre" && last.open) last.text += "\n".repeat(blanks + 1) + line.slice(2);
            else blocks.push({ kind: "pre", text: line.slice(2), open: true });
            blanks = 0;
        } else {
            const last = blocks[blocks.length - 1];
            if (last && last.kind === "pre") last.open = false;
            para.push(line);
            blanks = 0;
        }
    }
    flush();
    return blocks;
}

// Text with web addresses made into links. The address ends at a space or
// a closing bracket; a final full stop, comma or semicolon is not part of it.
export function appendLinked(parent, text) {
    const re = /https?:\/\/[^\s)]+/g;
    let at = 0, m;
    while ((m = re.exec(text)) !== null) {
        let url = m[0];
        const trimmed = url.replace(/[.,;:]+$/, "");
        re.lastIndex -= url.length - trimmed.length;
        url = trimmed;
        parent.append(text.slice(at, m.index));
        const a = document.createElement("a");
        a.href = url;
        a.textContent = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        parent.append(a);
        at = m.index + url.length;
    }
    parent.append(text.slice(at));
}

function render(box, blocks, lang) {
    box.replaceChildren();
    box.dir = lang === "ar" ? "rtl" : "ltr";
    for (const b of blocks) {
        const el = document.createElement(b.kind === "heading" ? "h3" : b.kind === "pre" ? "pre" : "p");
        if (b.kind === "pre") el.dir = "ltr";   // the notices are English
        appendLinked(el, b.text);
        box.appendChild(el);
    }
}

let loaded = "";

async function load() {
    const lang = getLanguage() === "ar" ? "ar" : "en";
    const box = document.getElementById("about-text");
    if (!box || loaded === lang) return;
    try {
        const res = await fetch(`about/about.${lang}.txt`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        render(box, parseAbout(await res.text()), lang);
        loaded = lang;
    } catch (e) {
        console.warn("About text not loaded:", e);
        box.textContent = t("about.error");
    }
}

export function initAbout() {
    for (const btn of document.querySelectorAll('[data-target="panel-about"]')) {
        btn.addEventListener("click", load);
    }
}
