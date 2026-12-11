# Third-party software

NinoxDocumentViewer ships the following open-source packages (production dependencies, resolved versions).
All licences permit use in closed-source commercial products. Apache-2.0 packages (pdf.js, docx-preview, pptx-renderer, ECharts)
require their licence and NOTICE files to be passed on with distributions; OFL-1.1 fonts may be embedded and
bundled but not sold on their own.

Generated from the production dependencies (originally `pnpm licenses list --prod`). Update after dependency changes, then replace the homepage of
`@cantoo/pdf-lib` (the package still lists the original project's `https://pdf-lib.js.org`) with the fork repository.

_Maintained_ and _Last release_ were checked by hand on 2026-10-23 against the npm registry and the source
repository (`@codemirror/merge` checked 2026-11-08; the rows of `@codemirror/commands`, `lang-markdown`, `merge`, `view` and `lucide-react` updated 2026-12-11), and are not produced by the command above. _Last release_ is the publish date of the package's newest
npm version, not of the version we ship. _Maintained_:

- **Yes**: a release within the last 24 months, or part of an actively released project (CodeMirror/Lezer), and
  neither deprecated nor archived.
- **Yes, old major**: the project is maintained, but we ship an old major line that no longer receives releases.
- **Low activity**: no release for more than 24 months, but the repository is not archived and still sees commits.
  Small, feature-complete utilities.
- **No**: no release for more than 24 months and no repository activity since 2024 or earlier.

| Package                      | Version      | Licence                                            | Homepage                                                | Maintained     | Last release |
| ---------------------------- | ------------ | -------------------------------------------------- | ------------------------------------------------------- | -------------- | ------------ |
| @aiden0z/pptx-renderer       | 1.4.0        | Apache-2.0                                         | https://github.com/aiden0z/pptx-renderer#readme         | Yes            | 2026-10-18   |
| @cantoo/pdf-lib              | 2.11.1       | MIT                                                | https://github.com/cantoo-scribe/pdf-lib                | Yes            | 2026-09-15   |
| @codemirror/autocomplete     | 6.20.4       | MIT                                                | https://github.com/codemirror/autocomplete              | Yes            | 2026-10-19   |
| @codemirror/commands         | 6.11.2       | MIT                                                | https://github.com/codemirror/commands                  | Yes            | 2026-11-25   |
| @codemirror/lang-css         | 6.3.1        | MIT                                                | https://github.com/codemirror/lang-css#readme           | Yes            | 2024-11-26   |
| @codemirror/lang-go          | 6.0.1        | MIT                                                | https://github.com/codemirror/lang-go#readme            | Yes            | 2024-05-29   |
| @codemirror/lang-html        | 6.4.12       | MIT                                                | https://github.com/codemirror/lang-html                 | Yes            | 2026-08-04   |
| @codemirror/lang-java        | 6.0.2        | MIT                                                | https://github.com/codemirror/lang-java#readme          | Yes            | 2025-06-19   |
| @codemirror/lang-javascript  | 6.2.5        | MIT                                                | https://github.com/codemirror/lang-javascript#readme    | Yes            | 2026-03-02   |
| @codemirror/lang-json        | 6.0.2        | MIT                                                | https://github.com/codemirror/lang-json#readme          | Yes            | 2025-06-19   |
| @codemirror/lang-markdown    | 6.5.3        | MIT                                                | https://github.com/codemirror/lang-markdown             | Yes            | 2026-11-28   |
| @codemirror/lang-php         | 6.0.2        | MIT                                                | https://github.com/codemirror/lang-php#readme           | Yes            | 2025-06-19   |
| @codemirror/lang-python      | 6.2.1        | MIT                                                | https://github.com/codemirror/lang-python#readme        | Yes            | 2025-05-14   |
| @codemirror/lang-rust        | 6.0.2        | MIT                                                | https://github.com/codemirror/lang-rust#readme          | Yes            | 2025-06-19   |
| @codemirror/lang-sql         | 6.10.0       | MIT                                                | https://github.com/codemirror/lang-sql#readme           | Yes            | 2025-09-16   |
| @codemirror/lang-xml         | 6.1.0        | MIT                                                | https://github.com/codemirror/lang-xml#readme           | Yes            | 2024-03-06   |
| @codemirror/lang-yaml        | 6.1.3        | MIT                                                | https://github.com/codemirror/lang-yaml#readme          | Yes            | 2026-03-24   |
| @codemirror/language         | 6.13.1       | MIT                                                | https://github.com/codemirror/language                  | Yes            | 2026-10-07   |
| @codemirror/legacy-modes     | 6.5.5        | MIT                                                | https://github.com/codemirror/legacy-modes              | Yes            | 2026-10-07   |
| @codemirror/merge            | 6.13.0       | MIT                                                | https://github.com/codemirror/merge                     | Yes            | 2026-11-25   |
| @codemirror/lint             | 6.9.8        | MIT                                                | https://github.com/codemirror/lint                      | Yes            | 2026-06-09   |
| @codemirror/state            | 6.7.6        | MIT                                                | https://github.com/codemirror/state                     | Yes            | 2026-09-22   |
| @codemirror/streamparser     | 6.0.0        | MIT                                                | https://github.com/codemirror/streamparser              | Yes            | 2026-10-07   |
| @codemirror/view             | 6.44.2       | MIT                                                | https://github.com/codemirror/view                      | Yes            | 2026-12-10   |
| @dimforge/rapier3d-compat    | 0.12.0       | Apache-2.0                                         | https://rapier.rs                                       | Yes, old major | 2026-09-25   |
| @fontsource/caveat           | 5.3.0        | OFL-1.1                                            | https://fontsource.org/fonts/caveat                     | Yes            | 2026-11-17   |
| @fontsource/dancing-script   | 5.3.0        | OFL-1.1                                            | https://fontsource.org/fonts/dancing-script             | Yes            | 2026-11-17   |
| @fontsource/great-vibes      | 5.3.0        | OFL-1.1                                            | https://fontsource.org/fonts/great-vibes                | Yes            | 2026-11-17   |
| @fontsource/homemade-apple   | 5.3.0        | Apache-2.0                                         | https://fontsource.org/fonts/homemade-apple             | Yes            | 2026-11-17   |
| @fontsource/sacramento       | 5.3.0        | OFL-1.1                                            | https://fontsource.org/fonts/sacramento                 | Yes            | 2026-11-17   |
| @fontsource/noto-sans        | 5.3.0        | OFL-1.1                                            | https://fontsource.org/fonts/noto-sans                  | Yes            | 2026-07-19   |
| @fontsource/noto-sans-mono   | 5.3.0        | OFL-1.1                                            | https://fontsource.org/fonts/noto-sans-mono             | Yes            | 2026-07-19   |
| @fontsource/noto-serif       | 5.3.0        | OFL-1.1                                            | https://fontsource.org/fonts/noto-serif                 | Yes            | 2026-07-19   |
| @lezer/common                | 1.5.5        | MIT                                                | https://github.com/lezer-parser/common                  | Yes            | 2026-10-22   |
| @lezer/css                   | 1.3.9        | MIT                                                | https://github.com/lezer-parser/css                     | Yes            | 2026-10-07   |
| @lezer/go                    | 1.0.1        | MIT                                                | https://github.com/lezer-parser/go#readme               | Yes            | 2025-05-12   |
| @lezer/highlight             | 1.2.5        | MIT                                                | https://github.com/lezer-parser/highlight               | Yes            | 2026-09-28   |
| @lezer/html                  | 1.3.13       | MIT                                                | https://github.com/lezer-parser/html#readme             | Yes            | 2025-12-22   |
| @lezer/java                  | 1.1.5        | MIT                                                | https://github.com/lezer-parser/java                    | Yes            | 2026-10-07   |
| @lezer/javascript            | 1.5.6        | MIT                                                | https://github.com/lezer-parser/javascript              | Yes            | 2026-10-01   |
| @lezer/json                  | 1.0.3        | MIT                                                | https://github.com/lezer-parser/json#readme             | Yes            | 2024-12-29   |
| @lezer/lr                    | 1.4.12       | MIT                                                | https://github.com/lezer-parser/lr                      | Yes            | 2026-10-07   |
| @lezer/markdown              | 1.8.1        | MIT                                                | https://github.com/lezer-parser/markdown                | Yes            | 2026-10-19   |
| @lezer/php                   | 1.0.6        | MIT                                                | https://github.com/lezer-parser/php                     | Yes            | 2026-08-31   |
| @lezer/python                | 1.1.19       | MIT                                                | https://github.com/lezer-parser/python                  | Yes            | 2026-05-28   |
| @lezer/rust                  | 1.0.3        | MIT                                                | https://github.com/lezer-parser/rust                    | Yes            | 2026-09-20   |
| @lezer/xml                   | 1.0.6        | MIT                                                | https://github.com/lezer-parser/xml#readme              | Yes            | 2024-12-27   |
| @lezer/yaml                  | 1.0.4        | MIT                                                | https://github.com/lezer-parser/yaml#readme             | Yes            | 2026-01-29   |
| @marijn/find-cluster-break   | 1.0.4        | MIT                                                | https://code.haverbeke.berlin/marijn/find-cluster-break | Yes            | 2026-08-21   |
| @pdf-lib/fontkit             | 1.1.1        | MIT                                                | https://github.com/Hopding/fontkit                      | No             | 2020-11-28   |
| @tweenjs/tween.js            | 23.1.3       | MIT                                                | https://github.com/tweenjs/tween.js                     | Yes, old major | 2024-07-26   |
| @types/stats.js              | 0.17.4       | MIT                                                | https://github.com/DefinitelyTyped/DefinitelyTyped      | Yes            | 2025-05-05   |
| @types/three                 | 0.186.0      | MIT                                                | https://github.com/DefinitelyTyped/DefinitelyTyped      | Yes            | 2026-09-11   |
| @types/webxr                 | 0.5.24       | MIT                                                | https://github.com/DefinitelyTyped/DefinitelyTyped      | Yes            | 2025-09-29   |
| argparse                     | 3.0.4        | PSF-2.0                                            | https://github.com/nodeca/argparse#readme               | Yes            | 2026-10-15   |
| core-util-is                 | 1.0.3        | MIT                                                | https://github.com/isaacs/core-util-is#readme           | Low activity   | 2021-08-31   |
| crelt                        | 1.0.7        | MIT                                                | https://code.haverbeke.berlin/marijn/crelt              | Yes            | 2026-06-27   |
| culori                       | 4.0.2        | MIT                                                | https://github.com/Evercoder/culori#readme              | Yes            | 2025-06-27   |
| docx-preview                 | 0.4.1        | Apache-2.0                                         | https://github.com/VolodymyrBaydalka/docxjs#readme      | Yes            | 2026-09-21   |
| dxf-viewer                   | 1.0.51       | MPL-2.0                                            | https://github.com/vagran/dxf-viewer#readme             | Yes            | 2026-10-17   |
| earcut                       | 3.2.4        | ISC                                                | https://github.com/mapbox/earcut#readme                 | Yes            | 2026-09-28   |
| echarts                      | 6.1.0        | Apache-2.0                                         | https://echarts.apache.org                              | Yes            | 2026-05-19   |
| entities                     | 8.1.0        | BSD-2-Clause                                       | https://github.com/fb55/entities#readme                 | Yes            | 2026-09-07   |
| fflate                       | 0.8.3        | MIT                                                | https://101arrowz.github.io/fflate                      | Yes            | 2026-05-16   |
| highlight.js                 | 11.12.0      | BSD-3-Clause                                       | https://highlightjs.org/                                | Yes            | 2026-08-12   |
| html-entities                | 2.6.0        | MIT                                                | https://github.com/mdevils/html-entities#readme         | Yes            | 2025-03-30   |
| immediate                    | 3.0.6        | MIT                                                | https://github.com/calvinmetcalf/immediate#readme       | No             | 2020-06-09   |
| inherits                     | 2.0.4        | ISC                                                | https://github.com/isaacs/inherits#readme               | Low activity   | 2019-06-19   |
| isarray                      | 1.0.0        | MIT                                                | https://github.com/juliangruber/isarray                 | Low activity   | 2019-07-08   |
| jszip                        | 3.10.2       | MIT (dual-licensed MIT OR GPL-3.0; used under MIT) | https://github.com/Stuk/jszip#readme                    | Yes            | 2026-09-08   |
| lie                          | 3.3.0        | MIT                                                | https://github.com/calvinmetcalf/lie#readme             | No             | 2018-03-06   |
| linkify-it                   | 6.1.0        | MIT                                                | https://github.com/markdown-it/linkify-it#readme        | Yes            | 2026-07-22   |
| loglevel                     | 1.9.2        | MIT                                                | https://github.com/pimterry/loglevel                    | Yes            | 2024-09-06   |
| lucide-react                 | 1.82.0       | ISC                                                | https://lucide.dev                                      | Yes            | 2026-12-11   |
| markdown-it                  | 15.0.3       | MIT                                                | https://github.com/markdown-it/markdown-it#readme       | Yes            | 2026-10-16   |
| mdurl                        | 2.1.0        | MIT                                                | https://github.com/markdown-it/mdurl#readme             | Yes            | 2026-07-22   |
| meshoptimizer                | 1.1.1        | MIT                                                | https://github.com/zeux/meshoptimizer                   | Yes            | 2026-09-25   |
| mtx-decompressor             | 1.9.0        | MPL-2.0                                            | https://github.com/ChristopherVR/mtx-decompressor       | Yes            | 2026-09-27   |
| node-html-better-parser      | 1.5.9        | MIT                                                | https://github.com/Sharcoux/node-html-parser            | Yes            | 2026-07-29   |
| opentype.js                  | 1.3.4        | MIT                                                | https://github.com/opentypejs/opentype.js#readme        | Yes, old major | 2026-05-06   |
| pako                         | 1.0.11       | (MIT AND Zlib)                                     | https://github.com/nodeca/pako                          | Yes, old major | 2026-09-12   |
| pdfjs-dist                   | 6.5.438      | Apache-2.0                                         | https://mozilla.github.io/pdf.js/                       | Yes            | 2026-10-03   |
| process-nextick-args         | 2.0.1        | MIT                                                | https://github.com/calvinmetcalf/process-nextick-args   | No             | 2019-06-19   |
| punycode.js                  | 2.3.1        | MIT                                                | https://mths.be/punycode                                | Low activity   | 2023-10-30   |
| react                        | 19.3.1       | MIT                                                | https://react.dev/                                      | Yes            | 2026-10-14   |
| react-dom                    | 19.3.1       | MIT                                                | https://react.dev/                                      | Yes            | 2026-10-14   |
| readable-stream              | 2.3.8        | MIT                                                | https://github.com/nodejs/readable-stream#readme        | Yes, old major | 2026-10-08   |
| safe-buffer                  | 5.1.2        | MIT                                                | https://github.com/feross/safe-buffer                   | No             | 2020-05-10   |
| scheduler                    | 0.28.0       | MIT                                                | https://react.dev/                                      | Yes            | 2026-09-09   |
| setimmediate                 | 1.0.5        | MIT                                                | https://github.com/YuzuJS/setImmediate#readme           | No             | 2016-09-12   |
| string.prototype.codepointat | 0.2.1        | MIT                                                | https://mths.be/codepointat                             | Yes, old major | 2026-10-13   |
| string_decoder               | 1.1.1        | MIT                                                | https://github.com/nodejs/string_decoder                | Low activity   | 2019-08-07   |
| style-mod                    | 4.1.4        | MIT                                                | https://code.haverbeke.berlin/marijn/style-mod          | Yes            | 2026-09-18   |
| three                        | 0.186.1      | MIT                                                | https://threejs.org/                                    | Yes            | 2026-09-24   |
| tiny-inflate                 | 1.0.3        | MIT                                                | https://github.com/devongovett/tiny-inflate             | No             | 2019-11-17   |
| tslib                        | 2.9.1, 2.3.0 | 0BSD                                               | https://www.typescriptlang.org/                         | Yes            | 2026-10-30   |
| uc.micro                     | 3.0.0        | MIT                                                | https://github.com/markdown-it/uc.micro#readme          | Yes            | 2026-07-22   |
| utif2                        | 4.1.0        | MIT                                                | https://github.com/photopea/UTIF.js                     | Low activity   | 2023-05-06   |
| util-deprecate               | 1.0.2        | MIT                                                | https://github.com/TooTallNate/util-deprecate           | No             | 2015-10-07   |
| w3c-keyname                  | 2.2.8        | MIT                                                | https://github.com/marijnh/w3c-keyname#readme           | Low activity   | 2023-06-07   |
| zod                          | 4.6.7        | MIT                                                | https://zod.dev                                         | Yes            | 2026-10-12   |
| zrender                      | 6.1.0        | BSD-3-Clause                                       | https://github.com/ecomfe/zrender#readme                | Yes            | 2026-05-04   |
| zustand                      | 5.1.0        | MIT                                                | https://github.com/pmndrs/zustand                       | Yes            | 2026-10-22   |

Three packages are forks published under a different npm name. The table rates the fork we ship, not the original
project:

| Package (fork)            | Fork repository                              | Original project                                                             | Original status (2026-10-23)                                                   |
| ------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `@cantoo/pdf-lib`         | https://github.com/cantoo-scribe/pdf-lib     | `pdf-lib`, https://github.com/Hopding/pdf-lib (forked via `vanielf/pdf-lib`) | Inactive: last release 1.17.1 on 2021-11-06, last commit 2021-11-12            |
| `@pdf-lib/fontkit`        | https://github.com/Hopding/fontkit           | `fontkit`, https://github.com/foliojs/fontkit                                | Maintained: last release 2.0.4 on 2024-08-09, commits in 2026; the fork is not |
| `node-html-better-parser` | https://github.com/Sharcoux/node-html-parser | `node-html-parser`, https://github.com/taoqf/node-html-parser                | Maintained: last release 9.0.5 on 2026-10-19                                   |

The CodeMirror and Lezer repositories on GitHub that some homepage links point to are archived read-only mirrors;
development moved to https://code.haverbeke.berlin in 2026. `@codemirror/lang-go` and `@codemirror/lang-xml` have
no recent release because the grammars are stable.

Every package rated _No_ or _Yes, old major_ except `@pdf-lib/fontkit` and the `dxf-viewer` dependencies below comes
in through `docx-preview` → `jszip` (`lie`, `immediate`, `setimmediate`, `pako` 1.x, `readable-stream` 2.x and its
dependencies). `@pdf-lib/fontkit` is a direct dependency and also pulls in `pako` 1.x.

`dxf-viewer` (DXF viewer) is MPL-2.0 like `mtx-decompressor` below; we ship it unmodified. It brings three.js for
WebGL rendering and `opentype.js` 1.x (with `tiny-inflate` and `string.prototype.codepointat`) for text, and is loaded
only when a DXF file is opened. `@types/three` is a regular dependency of `dxf-viewer` so its type declarations
compile; it and the packages it pulls in (`@dimforge/rapier3d-compat`, `@tweenjs/tween.js`, `meshoptimizer`,
`@types/stats.js`, `@types/webxr`) are not part of the browser bundle (checked on 2026-10-23 in the `vite build`
output).

`@aiden0z/pptx-renderer` (PPTX viewer) brings ECharts and ZRender for charts and `mtx-decompressor` for fonts
embedded in presentations. `mtx-decompressor` is MPL-2.0, a file-level copyleft licence: the unmodified files may be
bundled into closed-source code, but their source must stay available to recipients and their licence notice must be
passed on. All three are loaded only when a presentation is opened. ECharts pins `tslib` 2.3.0, hence the second
version.

`@napi-rs/canvas` (MIT) is an optional Node-only dependency of pdf.js and of the Node.js entry (`renderThumbnail`); it is not part of
the browser bundle and is not listed above. npm installs its prebuilt binary as a package of its own. The binary links Skia
(BSD-3-Clause) and further libraries; the `sbom.cdx.json` of each platform package lists them (144 entries, checked for
`@napi-rs/canvas-darwin-arm64` 1.2.1 on 2026-12-11): MIT, Apache-2.0, BSD, ISC, Zlib, Unlicense, libpng-2.0, IJG, ICU,
Unicode-3.0 and FTL (FreeType), plus four MPL-2.0 Rust crates (`cssparser`, `cssparser-macros`, `dtoa-short`, `selectors`;
file-level copyleft, unmodified). No GPL, LGPL or AGPL entry. Nine entries have no licence field there: the binary and its
`canvas` crate, `skia-fontations`, and the build tools `anstyle`, `clap`, `clap_builder`, `clap_lex`, `cxxbridge-cmd` and
`strsim`. Whoever ships that binary (for example in a container image) passes these notices on.

`utif2` (TIFF decoder of the Node.js entry) is listed as _Low activity_ by its npm release; its repository is not archived and
was last pushed to on 2026-11-12.
`argparse` is used only by markdown-it's command-line tool and is not part of the browser bundle either.

`readable-stream` 2.x and its dependencies (`core-util-is`, `inherits`, `isarray`, `process-nextick-args`,
`safe-buffer`, `string_decoder`, `util-deprecate`) are installed for jszip's Node build only. In the browser, jszip's
`browser` field resolves to its prebuilt `dist/jszip.min.js`, which contains no stream code, so none of these packages
reach the bundle. The installed `lie`, `immediate` and `setimmediate` are not bundled either; `jszip.min.js` ships its
own embedded copies of them and of `pako`. Verified on 2026-10-23 with a source-mapped `vite build`.

pdf.js loads fonts, character maps, image decoders and colour profiles at run time. `scripts/pdfjsAssets.ts` copies them from
`pdfjs-dist` 6.5.438 into `dist/lib/pdfjs/`, each folder with its licence files, and `THIRD_PARTY_LICENSES.txt` carries
the same texts. These assets are separate works with their own licences; they are not listed in the table above:

| Folder           | Asset                              | Licence                                            | Licence file in `pdfjs-dist`                                          |
| ---------------- | ---------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------- |
| `cmaps`          | Adobe CMaps (168 `.bcmap` files)   | BSD-3-Clause (Adobe)                               | `cmaps/LICENSE`                                                       |
| `standard_fonts` | Foxit fonts (10 `.pfb` files)      | BSD-3-Clause (PDFium Authors)                      | `standard_fonts/LICENSE_FOXIT`                                        |
| `wasm`           | OpenJPEG decoder                   | BSD-2-Clause                                       | `wasm/LICENSE_OPENJPEG`; wrapper `wasm/LICENSE_PDFJS_OPENJPEG` (BSD)  |
| `wasm`           | JBIG2 decoder (PDFium)             | BSD-3-Clause; the file also holds Apache-2.0 texts | `wasm/LICENSE_JBIG2`; wrapper `wasm/LICENSE_PDFJS_JBIG2` (Apache-2.0) |
| `wasm`           | qcms                               | MIT                                                | `wasm/LICENSE_QCMS`; wrapper `wasm/LICENSE_PDFJS_QCMS` (MIT)          |
| `wasm`           | QuickJS                            | MIT                                                | `wasm/LICENSE_QUICKJS`; wrapper `wasm/LICENSE_PDFJS_QUICKJS` (MIT)    |
| `iccs`           | ICC colour profile (1 `.icc` file) | CC0-1.0                                            | `iccs/LICENSE`                                                        |

`@pdf-lib/fontkit` has no licence file in its npm package. `scripts/third-party-licenses.mjs` adds the MIT text of
the upstream project (foliojs/fontkit, Copyright (c) 2014-present Devon Govett) to `THIRD_PARTY_LICENSES.txt`. The npm
package is a fork maintained by Andrew Dillon that publishes no copyright notice of its own; the line above is the one of
the upstream project.

`@pdf-lib/fontkit` ships a prebuilt `dist/fontkit.es.js` in which rollup inlined its devDependencies. Their code is in
`ninoxdocumentviewer.js` although none of them is a dependency of this package; they are not in the tables above. Checked with
the source map of the build (2026-12-11): at least part of each of them is in the build. The versions are the ranges
the fork declares, not the versions it built with.

| Inlined library                                                                       | Licence      | Copyright line (from)                                    |
| ------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------- |
| `@pdf-lib/restructure`, `@pdf-lib/brotli`, `unicode-trie`, `dfa`                      | MIT          | none: no licence file, `package.json` says MIT           |
| Google Brotli decoder (in `@pdf-lib/brotli`)                                          | Apache-2.0   | Copyright 2013 Google Inc. (source headers)              |
| `@pdf-lib/unicode-properties`                                                         | MIT          | Copyright 2018 (licence file)                            |
| `tiny-inflate`, `clone`, `deep-equal`, `base64-arraybuffer`, `iconv-lite`             | MIT          | licence files                                            |
| `buffer`, `base64-js`, `process-es6`                                                  | MIT          | licence files                                            |
| `ieee754` (in `buffer`)                                                               | BSD-3-Clause | Fair Oaks Labs, Inc. (licence file)                      |
| `inherits`                                                                            | ISC          | Isaac Z. Schlueter (licence file)                        |
| Node shims `events`, `stream`, `string_decoder`, `util` (rollup-plugin-node-builtins) | MIT          | Joyent, Inc. and other Node contributors (source header) |

`scripts/third-party-licenses.mjs` writes these texts into `THIRD_PARTY_LICENSES.txt` under `@pdf-lib/fontkit`: the
standard MIT text with the holder line of each package. Not checked: whether `unicode-trie` and `dfa` (and the upstream
projects of `@pdf-lib/restructure` and `@pdf-lib/brotli`) state a copyright line anywhere; their npm packages have none.

Development-only tools (not shipped) include Vite, Vitest, Playwright (Apache-2.0), `@axe-core/playwright`
(MPL-2.0) and, for PDF/A validation, veraPDF (GPL-3.0/MPL-2.0, downloaded into `.tools/` by `scripts/verapdf.sh`, never bundled).
