// Writes dist/lib/THIRD_PARTY_LICENSES.txt: the licence and NOTICE files of every production dependency (and
// its dependencies), so they travel with the package as Apache-2.0, MIT and OFL-1.1 require.
// shortcut: includes dependencies that are installed but not bundled (jszip's Node build), harmless; no dedupe by text.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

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
// @pdf-lib/fontkit publishes a prebuilt dist/fontkit.es.js in which rollup inlined its devDependencies, so their code
// ships in ninoxdocumentviewer.js although they are no dependency of ours. Holder lines are the ones in the licence files of
// those packages (clone, deep-equal, tiny-inflate, base64-arraybuffer, iconv-lite, buffer, base64-js, process-es6) or in
// the headers of fontkit.es.js (Joyent, Google); the text is the standard MIT text. Versions: the ranges of the fork.
const INLINED_MIT = [
  ["@pdf-lib/restructure ^0.0.1, @pdf-lib/brotli ^0.0.0", null],
  ["@pdf-lib/unicode-properties ^0.0.1", "2018"],
  [
    "unicode-trie ^0.3.0, dfa ^1.0.0 (package.json: MIT, author Devon Govett; no licence file)",
    null,
  ],
  ["tiny-inflate ^1.0.2", "2015-present Devon Govett"],
  ["clone ^1.0.1", "2011-2015 Paul Vorbach"],
  ["deep-equal ^1.0.0", "2012, 2013, 2014 James Halliday, 2009 Thomas Robinson"],
  ["base64-arraybuffer ^0.1.5", "2012 Niklas von Hertzen"],
  ["iconv-lite ^0.4.13", "2011 Alexander Shtuchkin"],
  ["buffer ^5.6.0", "Feross Aboukhadijeh, and other contributors."],
  ["base64-js (inside buffer)", "2014 Jameson Little"],
  ["process-es6 (rollup-plugin-node-globals)", "2013 Roman Shtylman"],
  [
    "events, stream, string_decoder, util shims (rollup-plugin-node-builtins; header in fontkit.es.js)",
    "Joyent, Inc. and other Node contributors",
  ],
];
const INLINED = `${MIT("2014-present Devon Govett")}

${"-".repeat(78)}
Code inlined into @pdf-lib/fontkit (dist/fontkit.es.js) by its build:
${INLINED_MIT.map(([name, holder]) =>
  holder
    ? `\n--- ${name}\n${MIT(holder)}`
    : `\n--- ${name}\nMIT (licence field of the package). The package ships no licence file and no copyright line; the MIT text above applies.`,
).join("\n")}

--- ieee754 (inside buffer), BSD-3-Clause
Copyright 2008 Fair Oaks Labs, Inc.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following
disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following
disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products
derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

--- inherits (rollup-plugin-node-builtins), ISC
Copyright (c) Isaac Z. Schlueter

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted,
provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.

--- Brotli decoder (the Brotli code of fontkit.es.js, from @pdf-lib/brotli), Apache-2.0
Copyright 2013 Google Inc. All Rights Reserved.

Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with the
License. You may obtain a copy of the License at

http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an
"AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the License for the specific
language governing permissions and limitations under the License.

The full text of the Apache License, Version 2.0 is in this file under pdfjs-dist.`;
const FALLBACK_TEXT = { "@pdf-lib/fontkit": INLINED };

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
        .map(
          (f) =>
            `\n--- ${relative(dir, f).split(sep).join("/")}\n${readFileSync(f, "utf8").trim()}\n`,
        )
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
  "Copyright 2013 Google Inc.",
  "Copyright (c) 2012 Niklas von Hertzen",
  "Copyright (c) Isaac Z. Schlueter",
]) {
  if (!text.includes(must)) throw new Error(`third-party licences: missing "${must}"`);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, text);
console.log(
  `dist/lib/THIRD_PARTY_LICENSES.txt: ${seen.size} packages, ${(text.length / 1024).toFixed(0)} kB`,
);
