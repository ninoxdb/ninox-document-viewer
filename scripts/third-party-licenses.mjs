// Writes dist/lib/THIRD_PARTY_LICENSES.txt: the licence and NOTICE files of every production dependency (and
// its dependencies), so they travel with the package as Apache-2.0, MIT and OFL-1.1 require.
// shortcut: includes dependencies that are installed but not bundled (jszip's Node build), harmless; no dedupe by text.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = process.cwd();
const out = join(root, "dist/lib/THIRD_PARTY_LICENSES.txt");
const LICENSE_FILE = /^(licen[sc]e|notice|copying|third[-_]party[-_]notices)([-._].*)?$/i;

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/** Finds node_modules/<name> the way Node does: next to the requiring package, then in every parent folder. */
function locate(name, fromDir) {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    if (dir === dirname(dir)) return null;
  }
}

// Packages that ship no licence file: the text of the upstream licence, so it still travels with the package.
// @pdf-lib/fontkit is a fork of foliojs/fontkit (MIT); the copyright line is the one of that project's LICENSE file.
const MIT = (holder) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const FALLBACK_TEXT = { "@pdf-lib/fontkit": MIT("2014-present Devon Govett") };

function licenseFiles(dir) {
  const files = [];
  // cmaps, standard_fonts, wasm and iccs are the pdf.js runtime assets that scripts/pdfjsAssets.ts copies into the package.
  for (const sub of ["", "licenses", "cmaps", "standard_fonts", "wasm", "iccs"]) {
    const base = join(dir, sub);
    if (!existsSync(base)) continue;
    for (const f of readdirSync(base)) {
      if (LICENSE_FILE.test(f) || /^LICENSE_/.test(f)) files.push(join(base, f));
    }
  }
  return files;
}

const seen = new Map();
(function walk(pkgDir, deps) {
  for (const name of Object.keys(deps ?? {})) {
    const dir = locate(name, pkgDir);
    if (!dir || seen.has(dir)) continue;
    const pkg = readJson(join(dir, "package.json"));
    seen.set(dir, pkg);
    walk(dir, pkg.dependencies);
  }
})(root, readJson(join(root, "package.json")).dependencies);

let text =
  "Licences of the third-party packages this package depends on.\nThe list of packages and licences is in THIRD_PARTY_NOTICES.md.\n";
for (const [dir, pkg] of [...seen].sort((a, b) => a[1].name.localeCompare(b[1].name))) {
  const files = licenseFiles(dir);
  const license = typeof pkg.license === "string" ? pkg.license : JSON.stringify(pkg.license);
  text += `\n${"=".repeat(78)}\n${pkg.name}@${pkg.version} (${license})\n${"=".repeat(78)}\n`;
  text += files.length
    ? files
        .map((f) => `\n--- ${f.slice(dir.length + 1)}\n${readFileSync(f, "utf8").trim()}\n`)
        .join("")
    : FALLBACK_TEXT[pkg.name]
      ? `\n--- (no licence file in the package; text of the upstream licence)\n${FALLBACK_TEXT[pkg.name]}\n`
      : "\n(no licence file in the package; see the licence field above)\n";
}

// Self-check: the packages whose licences demand a notice must be in the file with their text.
for (const must of [
  "pdfjs-dist@",
  "echarts@",
  "@aiden0z/pptx-renderer@",
  "Apache License",
  "wasm/LICENSE_OPENJPEG",
  "cmaps/LICENSE",
  "Copyright (c) 2014-present Devon Govett",
]) {
  if (!text.includes(must)) throw new Error(`third-party licences: missing "${must}"`);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, text);
console.log(
  `dist/lib/THIRD_PARTY_LICENSES.txt: ${seen.size} packages, ${(text.length / 1024).toFixed(0)} kB`,
);
