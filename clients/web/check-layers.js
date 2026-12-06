// Checks the layering of src/ (see README.md, "Source layout"): every import
// resolves to a file, and each folder only imports from the folders it may.
//
//   lib         nothing
//   components  nothing outside components/ (they are meant to be lifted out)
//   engine      engine, lib
//   app         everything
//
// Run: node check-layers.js   (make web-check)

const fs   = require("fs");
const path = require("path");

const ALLOWED = {
    lib:        ["lib"],
    components: ["components"],
    engine:     ["engine", "lib"],
    app:        ["app", "engine", "components", "lib"],
};
const root = path.join(__dirname, "src");
const bad  = [];
let files  = 0;

for (const dir of fs.readdirSync(root)) {
    if (!ALLOWED[dir]) { bad.push(`src/${dir}: unknown folder`); continue; }
    for (const f of fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith(".js"))) {
        ++files;
        const text = fs.readFileSync(path.join(root, dir, f), "utf8");
        for (const m of text.matchAll(/(?:from\s+|import\s+)"(\.[^"]+)"/g)) {
            const target = path.resolve(root, dir, m[1]);
            const rel    = path.relative(root, target);
            if (!fs.existsSync(target)) { bad.push(`${dir}/${f}: ${m[1]} does not exist`); continue; }
            const targetDir = rel.split(path.sep)[0];
            if (!ALLOWED[dir].includes(targetDir)) bad.push(`${dir}/${f}: imports ${rel}, but ${dir}/ may only use ${ALLOWED[dir].join(", ")}`);
        }
    }
}
if (bad.length) { console.error(bad.join("\n")); process.exit(1); }
console.log(`layers ok (${files} files)`);
