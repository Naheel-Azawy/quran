const fs   = require("fs");
const path = require("path");
const { parseXml, XmlElement } = require("@rgrove/parse-xml");

// Paths are relative to the project root, wherever this is run from.
const ROOT = path.resolve(__dirname, "..");


function locgen(sura, aya) {
    return Number(sura) * 1000 + Number(aya);
}

// The sura and the juzu of the top header of every page, zero-based. Default:
// those of the page's first aya. data/curated/page-headers.txt lists the pages where
// the printed Mushaf differs (see its header); this checks that it lists every
// page that needs a line and nothing that makes no sense.
function pageHeaders(pages, juzus, lines) {
    const PAGES = pages.length;
    const listed = new Map();
    for (let [i, l] of lines.entries()) {
        const m = l.match(/^(\d+)\s+(-|\d+)(?:\s+(\d+))?\s*$/);
        if (!m) throw new Error(`page-headers.txt: cannot read "${l}"`);
        const page = Number(m[1]);
        if (page < 1 || page > PAGES || listed.has(page)) {
            throw new Error(`page-headers.txt: page ${page} is out of range or listed twice`);
        }
        listed.set(page, { sura: m[2] == "-" ? null : Number(m[2]), juzu: m[3] ? Number(m[3]) : null });
    }

    const juzuOf = loc => { let j = 0; while (j < juzus.length && loc >= juzus[j]) ++j; return j; }; // one-based
    const out = [];
    for (let p = 0; p < PAGES; ++p) {
        const first = pages[p];
        const end   = p + 1 < PAGES ? pages[p + 1] : Infinity;
        const firstSura = Math.floor(first / 1000);
        // suras and juzus that have text on the page (end exclusive)
        const suras = new Set(), onPage = new Set();
        for (let s = firstSura; s <= 114 && s * 1000 + 1 < end; ++s) suras.add(s);
        onPage.add(juzuOf(first));
        for (let j = 0; j < juzus.length; ++j) if (juzus[j] > first && juzus[j] < end) onPage.add(j + 1);
        const e = listed.get(p + 1);
        const needed = suras.size > 1 || onPage.size > 1;
        if (needed && !e) {
            throw new Error(`page-headers.txt: page ${p + 1} has ${suras.size} suras and ${onPage.size} juzus, it needs a line`);
        }
        let sura = firstSura, juzu = juzuOf(first);
        if (e) {
            if (e.sura !== null) sura = e.sura;
            if (e.juzu !== null) juzu = e.juzu;
            if (!suras.has(sura)) throw new Error(`page-headers.txt: sura ${sura} is not on page ${p + 1}`);
            if (!onPage.has(juzu)) throw new Error(`page-headers.txt: juzu ${juzu} is not on page ${p + 1}`);
            if (!needed) throw new Error(`page-headers.txt: page ${p + 1} needs no line`);
        }
        out.push({ sura: sura - 1, juzu: juzu - 1 });
    }
    for (let page of listed.keys()) if (page > PAGES) throw new Error(`page-headers.txt: bad page ${page}`);
    return out;
}

function lineparse(line) {
    let a = line.split('|');
    return {
        sura: Number(a[0]),
        aya:  Number(a[1]),
        text: a[2]
    };
}

function open(f) {
    return fs.readFileSync(f)
        .toString()
        .replace(/\r/g, "")
        .split("\n");
}

// The metadata file is flat: <quran> holds one list per kind (<suras>, ...),
// and each entry of a list carries its values as attributes. Returns a function
// giving the attributes of every <tag> in <list>; it throws if there are none,
// so a changed or truncated file cannot yield an empty table.
function openXml(f) {
    const root = parseXml(fs.readFileSync(f, "utf8")).root;
    const elements = (parent, name) =>
        parent.children.filter(c => c instanceof XmlElement && c.name === name);
    return (list, tag) => {
        const found = elements(root, list).flatMap(l => elements(l, tag));
        if (!found.length) throw new Error(`${f}: no <${tag}> in <${list}>`);
        return found.map(e => e.attributes);
    };
}

// Letters only: no marks, one alef, one yeh, one heh. Used to check that a
// vocalized name spells the same word as the plain one.
function skeleton(str) {
    return str
        .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "")
        .replace(/[\u0671\u0622\u0623\u0625]/g, "\u0627")
        .replace(/\u0649/g, "\u064A")
        .replace(/\u0629/g, "\u0647");
}

function gen() {
    const LEN = 6236;
    const sourceDir  = `${ROOT}/data/source`;   // third-party texts, as downloaded
    const curatedDir = `${ROOT}/data/curated`;  // hand-maintained tables

    let meta      = openXml(`${sourceDir}/quran-data.xml`);
    let uthmani   = open(`${sourceDir}/quran-uthmani.txt`);
    let simple    = open(`${sourceDir}/quran-simple-clean.txt`);
    let sajdaWords = open(`${curatedDir}/sajda-words.txt`)
        .filter(l => l && l[0] != '#')
        .map(l => l.split('|').map(Number));

    // Header sura and juzu of the pages the printed Mushaf names differently,
    // see the header of page-headers.txt.
    let headerLines = open(`${curatedDir}/page-headers.txt`)
        .map(l => l.replace(/#.*/, "").trim())
        .filter(l => l);

    // Sura names with vowel marks, see the header of sura-names-vocalized.txt.
    let vocal = {};
    for (let l of open(`${curatedDir}/sura-names-vocalized.txt`)) {
        if (!l || l[0] == '#') continue;
        let [n, name] = l.split('|');
        vocal[Number(n)] = name;
    }

    let tanzilCopyright = uthmani.slice(LEN + 2, uthmani.length).join("\n");

    uthmani   = uthmani.slice(0, LEN);
    simple    = simple.slice(0, LEN);

    let out = {
        tanzilCopyright: tanzilCopyright,
        suraWord:    vocal[0],   // "sura", with marks
        suras:       [],
        juzus:       [],
        hizbs:       [],
        manzils:     [],
        rukus:       [],
        pages:       [],
        pageHeaders: [],   // per page { sura, juzu } of the top header, zero-based
        sajdas:      [],
        sajdasTypes: [],
        sajdaLines:  []   // { loc, first, last }: words of a sajda line, see sajda-words.txt
    };

    for (let s of meta("suras", "sura")) {
        out.suras.push({
            index:  Number(s.index),
            ayas:   [],
            start:  Number(s.start),
            name:   s.name,
            nameVocal: vocal[Number(s.index)],
            nameEn: s.tname,
            nameTr: s.ename,
            type:   s.type.toLowerCase(),
            order:  Number(s.order),
            rukus:  Number(s.rukus)
        });
    }

    if (!out.suraWord || out.suras.some(s => !s.nameVocal)) {
        throw new Error("sura-names-vocalized.txt: a name is missing (line 0 and 1..114 are needed)");
    }
    for (let s of out.suras) {
        if (skeleton(s.nameVocal) != skeleton(s.name)) {
            throw new Error(`sura-names-vocalized.txt: sura ${s.index} is "${s.nameVocal}", plain name is "${s.name}"`);
        }
    }

    for (let e of meta("juzs", "juz")) {
        out.juzus.push(locgen(e.sura, e.aya));
    }

    for (let e of meta("hizbs", "quarter")) {
        out.hizbs.push(locgen(e.sura, e.aya));
    }

    for (let e of meta("manzils", "manzil")) {
        out.manzils.push(locgen(e.sura, e.aya));
    }

    for (let e of meta("rukus", "ruku")) {
        out.rukus.push(locgen(e.sura, e.aya));
    }

    for (let e of meta("pages", "page")) {
        out.pages.push(locgen(e.sura, e.aya));
    }

    out.pageHeaders = pageHeaders(out.pages, out.juzus, headerLines);

    for (let e of meta("sajdas", "sajda")) {
        out.sajdas.push(locgen(e.sura, e.aya));
    }

    for (let e of meta("sajdas", "sajda")) {
        out.sajdasTypes.push(e.type);
    }

    // Every line belongs to the first sajda at or after it in the same sura,
    // and every sajda needs a line.
    let covered = new Set();
    for (let [i, [sura, aya, first, last]] of sajdaWords.entries()) {
        const loc = locgen(sura, aya);
        const owner = out.sajdas.findIndex(s => s >= loc && Math.floor(s / 1000) == sura);
        if (owner < 0) {
            throw new Error(`sajda-words.txt line ${i + 1}: ${sura}:${aya} is not at or before a sajda of its sura`);
        }
        covered.add(owner);
        out.sajdaLines.push({ loc, first, last });
    }
    for (let i = 0; i < out.sajdas.length; ++i) {
        if (!covered.has(i)) {
            throw new Error(`sajda-words.txt has no line for sajda ${i + 1} of quran-data.xml`);
        }
    }

    out.tafseer = {
        arMuyassar: [],
        enSahih:    [],
        ruSahih:    [],
        ierab:      []
    };

    for (let i = 0; i < uthmani.length; ++i) {
        let a = lineparse(uthmani[i]);
        let s = lineparse(simple[i]);

        let l = locgen(a.sura, a.aya);
        let j = 0;
        while (j < out.juzus.length) {
            if (l < out.juzus[j])
                break;
            ++j;
        }
        let p = 0;
        while (p < out.pages.length) {
            if (l < out.pages[p])
                break;
            ++p;
        }
        if (a.aya == 1) {
            a.text = a.text.replace("بِّسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ ", "");
            a.text = a.text.replace("بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ ", "");
            s.text = s.text.replace("بسم الله الرحمن الرحيم ", "");
        }
        out.suras[a.sura - 1].ayas[a.aya - 1] = {
            index:      i,
            page:       p,
            loc:        l,
            juzu:       j,
            text:       a.text,
            textSimple: s.text
        };
    }

    return out;
}

function main(production) {
    let o = gen();
    fs.writeFileSync(`${ROOT}/build/quran.json`,
        JSON.stringify(o, null, production ? 0 : 4));
}

// module.exports = main;
main(false);
