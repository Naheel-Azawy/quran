// Marks parts of a text without changing its markup, where the browser can (CSS
// Custom Highlight API): an element around some letters of a word can break the way they
// join. Elsewhere whole words are wrapped in <mark>, which is safe.

const NAME = "search-match"; // ::highlight(search-match) in style.css
const native = typeof Highlight === "function" && typeof CSS !== "undefined" && !!CSS.highlights;

export function clearHighlights() {
    if (native) CSS.highlights.delete(NAME);
}

// Sets el's text and marks the spans [[start, end], ...], in order, in it.
export function setHighlightedText(el, text, spans) {
    if (native) {
        el.textContent = text;
        const node = el.firstChild;
        if (!node) return;
        let set = CSS.highlights.get(NAME);
        if (!set) CSS.highlights.set(NAME, set = new Highlight());
        for (const [start, end] of spans) {
            const range = document.createRange();
            range.setStart(node, start);
            range.setEnd(node, end);
            set.add(range);
        }
        return;
    }
    el.textContent = "";
    let at = 0;
    for (const [s, e] of spans) {
        const start = Math.max(at, text.lastIndexOf(" ", s) + 1);
        const next  = text.indexOf(" ", e);
        const end   = next < 0 ? text.length : next;
        if (end <= start) continue; // the same word again
        const mark = document.createElement("mark");
        mark.className   = "search-match";
        mark.textContent = text.slice(start, end);
        el.append(text.slice(at, start), mark);
        at = end;
    }
    el.append(text.slice(at));
}
