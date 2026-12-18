<img src="assets/icon.svg" width="64" height="64" alt="">

# NinoxDocumentViewer

Browser-only viewer and editor for PDF, images, Word (DOCX) documents, PowerPoint (PPTX) presentations, Excel (XLSX) workbooks, DXF drawings and text files, built as a replacement for
commercial PDF viewer SDKs. It runs entirely on the client — no server, no cookies — and uses only open-source
libraries with licences that allow closed-source commercial use (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

It ships as a React component / JavaScript package and as a standalone web app.

## Features

| Area                | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Viewing             | PDF (incl. encrypted, PDF/A-3 with attachments), PNG, JPEG, GIF, BMP, WebP, HEIC/AVIF where the browser can decode them, DOCX, PPTX, XLSX, DXF. Virtualized rendering for large files, zoom (buttons, presets, auto/fit width/fit page, Ctrl+wheel, pinch), pan tool, text selection and copy, clickable links.                                                                                                                                                                                                                                                     |
| Design              | Classic and Modern designs, light / dark / system theme, UI in English (US and UK), German, Spanish, French and Italian, responsive layout: on phones the sidebars become a drawer and a bottom sheet; elsewhere both sidebars can be resized (remembered). Ribbon tabs as labels, icons or both (icons when labels do not fit). Settings are kept in IndexedDB.                                                                                                                                                                                                    |
| Left panel          | Page thumbnails with page operations (drag to reorder, move up/down, rotate, delete, insert pages from files or by dropping PDFs/images, blank pages, bookmarks, expanded grid mode, thumbnail size fit width or 80–300 px), table of contents, PDF layers (show/hide, kept in print and export), user bookmarks, attachments (download, add), digital signature fields and placed signatures.                                                                                                                                                                      |
| Right panel         | Properties of the selected annotation or the active tool, comments (replies, done/reopen, filter, clear all), form field properties.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Annotations         | Highlight, underline, strike-out, squiggly (text selection or area), pen, marker, highlighter, eraser, line, arrow, rectangle, ellipse, polygon, polyline, text boxes with font/size/bold/italic/colour/alignment, callouts, insert/replace text marks (carets), sticky notes, standard and custom stamps, images, handwritten signatures. Fill & Sign tab with check, cross and date. Select (also several: box, Shift/Ctrl+click, Ctrl+A), move, resize, lock, bring to front, delete, copy/cut/paste (Ctrl+C/X/V, within the browser tab), undo/redo, hide/show. |
| Signatures & stamps | Draw, type or upload a signature, save it, place it freely or into a signature field. Custom stamps. Both libraries can be exported and imported as JSON files.                                                                                                                                                                                                                                                                                                                                                                                                     |
| Forms               | Fill existing AcroForm fields; design mode to place and edit text fields, check boxes and radio groups with captions, list boxes, combo boxes, signature fields and labels; select several fields to move, delete or align them; search and filter the field list.                                                                                                                                                                                                                                                                                                  |
| XFDF                | Import and export XFDF in the format the host stores, round-trip exact.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Search              | Full-text search with all matches highlighted, case and whole-word options.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Export              | PDF 1.4–2.0, PDF/A-1b/2b/3b, PNG, JPEG (multi-page as ZIP); all pages, current page or range; annotations editable, flattened or excluded; flatten forms; password protection with permissions.                                                                                                                                                                                                                                                                                                                                                                     |
| Print               | Through the browser print dialog; page range, annotations on/off, orientation, fit to page or actual size.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| DOCX, PPTX, XLSX    | Read-only view, export as PDF, print, or "Annotate as PDF" to use all PDF tools on it. Presentations show text, pictures, shapes, tables and charts. Workbooks are shown as printed pages per the sheet's page setup, with a worksheet picker.                                                                                                                                                                                                                                                                                                                      |
| DXF                 | Read-only view with pan and zoom (WebGL), layer list to show and hide layers, export as PDF, print, or "Annotate as PDF"; exports place the visible layers on one A3 page. DWG is not supported; the viewer asks to save the drawing as DXF.                                                                                                                                                                                                                                                                                                                        |
| Text                | Edit text files (TXT, Markdown, JSON, XML/HTML, YAML, CSV, logs, common code files; any other UTF-8 file as plain text) with syntax highlighting. Markdown can be shown as source, preview, or both side by side with optional synced scrolling; the choice is remembered. Optional line numbers, folding of JSON objects, Markdown sections (source and preview) and code blocks, collapse/expand all. Save keeps the line endings and byte order mark; print uses the rendered view.                                                                              |

## Setup

Requires Node 24 (see `.nvmrc` / `mise.toml`). Install dependencies with `npm ci` (see [Development](#development)).

```sh
npm run dev         # demo app on http://localhost:5173
```

## Commands

| Purpose                | Command                                                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Dev server (demo app)  | `npm run dev`                                                                                                        |
| Build app + package    | `npm run build`                                                                                                      |
| Rebuild demo samples   | `npm run samples` → `samples/documents/` (fictional files shown on the demo start page; committed)                   |
| Build package only     | `npm run build:lib` → `dist/lib`, `dist/types`                                                                       |
| Type check             | `npm run typecheck`                                                                                                  |
| Lint / format          | `npm run lint` / `npm run format`                                                                                    |
| Unit tests             | `npm test` (single file: `npm test -- src/lib/geometry.test.ts`)                                                     |
| Coverage               | `npm run test:coverage`                                                                                              |
| E2E tests              | `npm run test:e2e` (single spec: `npm run test:e2e -- tests/e2e/forms.spec.ts`)                                      |
| Full check (CI parity) | `npm run check`                                                                                                      |
| PDF/A validation       | `scripts/verapdf.sh file.pdf …` (installs Java via mise and veraPDF into `.tools/` on first run)                     |
| PDF/A regression run   | `node scripts/verapdf-exports.ts [--samples]` (exports a synthetic document in every PDF/A flavour and validates it) |

No environment variables are needed.

## Development

The package is built with Vite; Vite, Vitest and Playwright are dev tooling only. React and React DOM are peer
dependencies, so the bundle contains the host's single React.

- Install with `npm ci`. The dev tooling needs Node 24 (`.nvmrc`, `mise.toml`), e.g. `mise exec node@24 -- npm test`.
- `npm run build` builds the demo app and the package (`dist/lib`, `dist/types`); `npm run check` runs typecheck, lint, tests with coverage and the e2e suite.
- `exports` points at the built files in `dist`; run `npm run build:lib` before consuming the package from a local checkout.

## Using the package

```tsx
import { NinoxDocumentViewer, type NinoxDocumentViewerHandle } from "@ninox/ninox-document-viewer";
import "@ninox/ninox-document-viewer/style.css";

const ref = useRef<NinoxDocumentViewerHandle>(null);

<div style={{ height: "100vh" }}>
  <NinoxDocumentViewer
    ref={ref}
    file={{ bytes, name: "invoice.pdf" }}
    xfdf={storedXfdf} // annotations stored next to the PDF
    pdfjsAssetsUrl="/static/ndv/pdfjs/"
    onDocumentChange={() => setDirty(true)}
  />
</div>;

// Save annotations back to the host:
const xfdf = ref.current!.exportXfdf();
const pdf = await ref.current!.exportPdf({ annotations: "flatten" });
```

Without React (e.g. Angular):

```ts
import { mountViewer } from "@ninox/ninox-document-viewer";

const viewer = mountViewer(element, { file: { bytes, name: "scan.png" }, locale: "de" });
const api = await viewer.ready;
viewer.destroy();
```

Props: `file`, `xfdf`, `design` (`classic` | `modern`), `theme` (a forced `design` or `theme` hides that choice in the
settings), `titleBarColor` (`{ background, foreground }` CSS colours replacing the brand colours of the title bar and ribbon
head in both themes), `appName` (product name above the file name in the title bar; default "NinoxDocumentViewer", translated),
`locale` (default UI language, see below), `author`, `authorId`
(user id stored on new annotations and replies; with `author` it decides which annotations the user may change), `users`
(`{ id, name }[]` for `@` mentions and the "Mentions me" filter), `readOnly`, `onClose` (called without arguments),
`saveOnClose` (the host saves on `onClose`: shows the setting "When closing with unsaved changes"), `onDiscard` (close
without any write; with `saveOnClose` the viewer asks Save / Don't save / Cancel on a close with unsaved changes and offers
"Close without saving…"), `languageFixed` (see below), `onDownloadOriginal`, `allowSave`,
`allowPrint` (default `true`; `false` hides Print, blocks Ctrl/Cmd+P and PNG/JPEG export in every mode; a UI control,
not a security boundary: the browser menu, screenshots and PDF export via `allowSave` remain host concerns),
`onFullscreenChange` (shows the full-screen toggle and reports its state), `storage`
(`KeyValueStore` or `"memory"`), `workspaceStamps` (`{ canManage }`: shared stamps under the storage key
`library:workspace-stamps`; `canManage` creates, deletes, exports and imports them; a rejected write of that key shows an
error, see ADR 0004), `libraryOnServer` (signatures and stamps are stored by the host; changes the storage hint in the
settings), `platform` (`PlatformAdapter` for Electron/Capacitor), `pdfjsAssetsUrl`,
`titleBar` (default `true`; `false` hides the title bar for hosts with their own, see below), `ribbon` (default `true`; `false` hides the ribbon:
no tools, main menu or side panels, while pages, the status bar, the search shortcut and form filling keep working), `structuralSave` (default
`false`; the host saves page, attachment and form changes by replacing the PDF: the viewer confirms invalidated signatures,
flattening foreign annotations and deleting annotated pages, and disables those tools with the reason where the PDF cannot be
rewritten; without it a host `file` keeps them disabled; demo app: `?structuralSave=1`), `samples`, `onDocumentChange`,
`versioning` (`VersioningHost`: create, list, open, compare, restore and delete versions; the Versions tab is shown for every file type, Create version for PDFs and images only, Compare for PDFs, images and text files, where "Show differences" marks the changes side by side inside the text; `canDelete` offers Delete, `remove(n)` deletes archived version n, `upload(file, comment)` offers "Upload new version…" for a file of the same type; see
`docs/adr/0016-document-versioning-host-api.md`), `onFlatten` (stores the document with all annotations drawn into the pages; offers "Flatten annotations…" for PDFs and images), `onSave` (`() => Promise<void>`: saves pending changes without closing; writable PDFs and images get a Save icon in the top row and a "Save" menu item, disabled while nothing is unsaved, and Ctrl/Cmd+S saves instead of opening Save as / Export, which moves to Ctrl/Cmd+Shift+S; text files use `onSaveText` the same way), `openAction` (`{ label, onSelect }`: an icon directly before Full screen, named and tooltipped by `label`), `onPickFile` (`({ name, bytes, type }) => void | Promise<void>`, only without `file`: upload mode; a file the user opens through the start page, a drop, Ctrl/Cmd+O with the focus in the viewer, the main menu or the title bar goes to the host instead of being opened; only kinds the viewer can display reach it, never `.dwg`, `.xfdf` or unknown files, which show the unsupported-file message; the viewer shows its loading state until the promise settles, ignores further picks meanwhile, then shows the start page again without an error of its own; no samples; the start page collapses the supported-formats list; in a box under 340 px high or 440 px wide it shrinks to a one-line drop zone, and on touch devices the drop title and hint are hidden and the Open file button is larger), `documentInfo` (async source of the "Document information" dialog; without it, PDFs show name, type, size and protection from the viewer), `signingLine` (`{ mode: "optional" | "always", userName, userId }`: the signature dialog offers a signing line `Signed with NinoxDocumentViewer | <userName> [<userId>] | <UTC time>` at the bottom of new signatures, unchecked or always on), `onProtect` (`(bytes) => Promise<void>`: offers "Protect document…" for PDFs; the bytes have signatures and stamps drawn in and are encrypted with write protection or the user's permissions password, never an open password). Handle: `open`, `importXfdf`, `exportXfdf`, `exportPdf`, `isChangedSinceOpen` (layer show/hide does not count), `hasXfdfContent`,
`getDocument`, `store`, and for storing annotations inside the PDF instead of an `.xfdf`:
`canEmbedAnnotations()` (async; a PDF that is not encrypted (also not with an owner password only), without signed
signature fields, pages unchanged, no annotation with detail the writer cannot reproduce), `hasStructuralChanges()` (pages,
attachments or form fields differ from the opened document),
`isViewerOutput()` (the opened PDF's Info `Producer` is `NinoxDocumentViewer`), `hostXfdfImported()` (the `xfdf` prop was empty or
imported without error or warning) and `exportAnnotatedPdf({ burnStamps? })` (the PDF with all annotations, source title/author and the
layer state as opened; `burnStamps` draws stamps and signatures without replies into the pages; rejects on any export warning),
`exportBurnedIn()`, `exportXfdfWithoutStamps()`, `versionThumbnail()`, `confirmStampsNotPermanent(reason, canLock)`, `markSaved()` (after a host save during the session: resets the
baseline of `isChangedSinceOpen()`, `hasStructuralChanges()` and `hostXfdfImported()`).

Hosts with their own title bar pass `titleBar={false}`. Open, save/export, print and settings then sit in a
main menu (burger button, top left); for PDFs and images the panel toggles and search move into the ribbon's tab row. Try it
in the demo app with `?titlebar=0`.

UI languages: `en-US`, `en-GB`, `de-DE`, `es-ES`, `fr-FR`, `it-IT`, `ca-ES`, `pl-PL`, `ru-RU`, `zh-CN`, `zh-TW`. The viewer
uses the language the user picked in the settings; otherwise the `locale` prop (any BCP 47 tag, e.g. `de` or `es-MX`), then
the browser languages in order, matched by region and then by language (`en-AU` → `en-GB`, `es-MX` → `es-ES`, `zh-HK` →
`zh-TW`), and finally `en-US`. With `languageFixed` only the `locale` prop counts: the settings hide the language field and a
stored choice is ignored (but kept). `hostLocaleFor(language, navigator.languages)` (exported) returns `en-GB` for a host's
`en` when a browser language is British English, and `language` otherwise.

Deploying the package: serve `dist/lib/assets/` (pdf.js worker, export fonts) next to `ninoxdocumentviewer.js`, and
`dist/lib/pdfjs/` (CMaps, standard fonts, wasm decoders, ICC profiles) at the URL passed as `pdfjsAssetsUrl`.

## Architecture

```
src/
  app/          demo app entry
  components/   React UI (NinoxDocumentViewer root, page layers, sidebars, dialogs, styles)
  state/        per-instance store (zustand), runtime (file bytes, pdf.js docs), controller (open/export/print/search)
  lib/          pure logic: model + mutations, geometry, history, search, tools, XFDF, annotation import,
                PDF export (appearance streams, forms, page assembly, PDF/A, encryption), DOCX, PPTX, XLSX, text, storage, i18n
  index.ts      package entry; mount.tsx for non-React hosts; thumbnail.ts and core.ts the Node.js entries
docs/adr/       architecture decisions
tests/          fixtures and Playwright E2E specs
```

Key decisions: [pdf.js + pdf-lib stack](docs/adr/0001-pdf-rendering-and-editing-stack.md) ·
[document model & undo](docs/adr/0002-document-model-and-undo.md) ·
[client-side DOCX](docs/adr/0003-docx-client-side.md) ·
[platform adapters & storage](docs/adr/0004-platform-adapters-and-storage.md) ·
[XFDF compatibility](docs/adr/0005-xfdf-compatibility.md) ·
[coverage scope](docs/adr/0006-test-coverage-scope.md) ·
[PDF/A export](docs/adr/0007-pdfa-export.md) ·
[text files and Markdown](docs/adr/0008-text-files-and-markdown.md) ·
[CodeMirror editor](docs/adr/0009-codemirror-editor.md) ·
[client-side PPTX](docs/adr/0010-pptx-client-side.md) ·
[client-side XLSX](docs/adr/0011-xlsx-client-side.md) ·
[PDF layers](docs/adr/0012-pdf-optional-content.md) ·
[client-side DXF, no DWG](docs/adr/0013-dxf-client-side-no-dwg.md) ·
[UI languages](docs/adr/0014-ui-languages.md) ·
[optional title bar](docs/adr/0015-optional-title-bar.md) ·
[headless core](docs/adr/0018-headless-core.md)

### Adding a UI language

1. Copy `src/lib/i18n/messages/es.ts` to a new file and translate every message. Keep the `{placeholders}`, and
   give count messages (`{ one, other }`) the plural categories the language needs
   ([CLDR plural rules](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html)).
2. Add the tag to `LOCALE_TAGS` and its own name to `LOCALE_LABELS` in `src/lib/i18n/locales.ts`, and add a language
   fallback in `LANGUAGE_DEFAULTS`. Register the catalog in `CATALOGS` in `src/lib/i18n/translate.ts`.
3. Run `npm run typecheck`; it lists the XLSX tables (`src/lib/xlsx/numberFormat.ts`, `html.ts`) that need separators,
   month and day names, date formats and TRUE/FALSE for the new language.
4. Run `npm test -- src/lib/i18n`; the catalog test checks every message for empty texts and placeholders.

### Thumbnails in Node.js

`renderThumbnail` makes a JPEG thumbnail on a server, without a browser: page 1 of a PDF, or an image (PNG, JPEG, GIF, BMP,
WebP, AVIF, TIFF; the first frame of an animation, page 1 of a TIFF; upright by the EXIF orientation, except for TIFF). It has its own entry, so a server loads
neither React nor the viewer.

```ts
import { renderThumbnail } from "@ninox/ninox-document-viewer/thumbnail";

const thumbnail = await renderThumbnail(bytes, { maxSize: 1024, quality: 0.8 });
if (thumbnail) await writeFile("thumb.jpg", thumbnail.bytes);
```

- Returns `{ bytes, mimeType: "image/jpeg", width, height }`, or `null` when the file has no thumbnail: another file kind,
  HEIC, a CMYK TIFF or a DNG raw file, an image with an unreadable header, or a PDF that needs a password. The kind is read from the content.
- `maxSize` is the longest side in pixels (default 1024; images are never enlarged), `quality` the JPEG quality 0..1
  (default 0.8). Transparent pixels become white.
- `maxPixels` (default 100 000 000, about 400 MB while decoding, up to three times as much for a TIFF) is the largest image
  that is decoded. It is checked on the
  image header before decoding, and a larger image throws `ThumbnailTooLargeError`. Damaged files throw too.
- Text in a standard PDF font that the PDF does not embed (Helvetica, Times, Courier, Symbol, ZapfDingbats, and names that
  pdf.js maps to them, such as Arial, Times New Roman and Courier New) is drawn with the fonts that come with `pdfjs-dist`.
  Text in another font that the PDF does not embed needs a font of the machine and is missing where there is none.
- Rendering runs on the calling thread, and a crafted file can keep it busy for long. Servers that take files from users
  should call it in a worker thread or child process with a timeout.
- Needs Node.js 22.23.4 or later and the optional dependency `@napi-rs/canvas`, which npm installs by default. The entry is an
  ES module.

### Headless core in Node.js (PDF, images and Office text)

`@ninox/ninox-document-viewer/core` gives a host the viewer's document logic on a server, without a browser, so it can
build its own tools on it, for example tools AI agents call to read, annotate, comment on, fill, export and render
documents. Results are the same as in the viewer: the viewer calls the same functions to open files, import and export
XFDF and build the host save. Storage, versions, permissions and tool definitions stay with the host
([ADR 0018](docs/adr/0018-headless-core.md)).

```ts
import {
  openDocument,
  applyXfdf,
  toXfdf,
  exportPdf,
  renderPage,
  mutations,
  create,
  diff,
} from "@ninox/ninox-document-viewer/core";

const doc = await openDocument(bytes, { name: "contract.pdf", password, xfdf: storedXfdf });
const text = (await doc.pageText(0)).text;
const { matches, truncated } = await doc.search("termination", { wholeWord: true }); // at most maxMatches (10,000)
const [hit] = matches;
const who = { author: "Review agent", authorId: "agent-42" }; // required for annotations and replies

let model = mutations.addAnnotations(doc.model, [
  create.textMarkup({
    ...who,
    pageId: doc.model.pages[hit.pageIndex].id,
    type: "highlight",
    quadPoints: hit.quadPoints,
  }),
  create.note({
    ...who,
    pageId: doc.model.pages[0].id,
    at: { x: 72, y: 760 },
    contents: "Please check @Jane Doe",
  }),
]);
model = mutations.setFormValue(model, "customer.name", "Jane Doe");

const xfdf = toXfdf(doc, model); // as the viewer's exportXfdf(), with <delete> records
const { bytes: pdf } = await exportPdf(doc, model); // as exportAnnotatedPdf(); options: flatten, burnStamps, PDF/A, protection, pages
const png = await renderPage(doc, model, 0, { maxSize: 1600, format: "png" }); // page image with annotations
const changes = diff(doc.model, model); // annotations (and their order), replies, values, fields, pages, bookmarks, attachments, layers; `structural`
await doc.close();
```

- `openDocument` reads the kind from the content: PDF or image (PNG, JPEG, GIF, BMP, WebP, AVIF, TIFF; not HEIC). It
  returns the model, `outline`, `attachments` (with bytes), `layers`, `signatureFields` and `warnings`; `pageText`,
  `search` and `textQuads` read the text. `search` returns `{ matches, truncated }` for every kind (image and blank
  pages have no text): at most `maxMatches` matches (default 10,000, `DEFAULT_MAX_MATCHES`), each with `excerpt` and
  `quadPoints` for text markup, and `truncated: true` when the document has more, so a broad term in a large PDF
  cannot tie up a server and an agent reading the JSON sees that the list is incomplete. The quads are the viewer's search and
  selection boxes: the core lays the text out as the viewer's pdf.js text layer does, in the fonts that the process
  running the core resolves `sans-serif`, `serif` and `monospace` to, measured with `@napi-rs/canvas`. Box positions
  therefore depend on the fonts installed there. The viewer uses the user's browser fonts for the same families:
  Arial, Times New Roman and Courier New on Windows, Helvetica, Times and Courier on macOS, and usually DejaVu or
  Liberation fonts on Linux. With the same or metric-compatible fonts (Liberation Sans, Serif and Mono match Arial,
  Times New Roman and Courier New), the boxes are within 1 pt of what Chromium shows at 100 % zoom and above. Below
  100 %, the browser's pixel rounding moves the viewer's own boxes further. With other fonts, positions inside a line
  can drift by up to about 1 % of the line's width (about 4 pt on a 450 pt line); the start and end of each text item
  stay exact. Without `@napi-rs/canvas`, or when a font reports no ascent, characters follow the PDF font's glyph
  widths instead; an unknown family still resolves to the system's default font. Wrong or missing passwords throw
  `PdfPasswordError`.
- `create` makes annotations (text markup, ink, line and arrow, rectangle, ellipse, polygon, polyline, text box, callout,
  insert and replace marks, note, text and image stamp, check, cross, date), replies, form fields (including signature
  fields), bookmarks and blank pages. `author` and `authorId` are required, here and in `mutations.addReply`
  (`CoreError` `AUTHOR_REQUIRED`). Defaults are the viewer's, from the same code: `textStamp` gives a built-in label in
  any UI language (`GENEHMIGT`, `APPROVED`) its colour and other labels the stamp dialog's custom colour, adds the
  "author, date" line (date format of `locale`, default the label's language; time zone of the process; `subLabel: null`
  leaves it out) and sizes the stamp to match; `blankPage({ model, index })` takes the size of the page before `index`,
  as "Insert blank page" does, and A4 only without one.
- No handwritten signatures from the core (owner decision; signing is the user's act in the viewer): there is no factory
  for signatures or signing lines, and `mutations.addAnnotations`, `insertPages` and `updateAnnotation` throw
  `CoreError` `SIGNATURE_NOT_ALLOWED` when they would add a signature or signing line or change one. Signatures already
  in a document stay readable, movable, resizable and deletable. `applyXfdf` refuses a signature or signing line the
  model does not have yet, and an existing signature re-sent without its flag or signing line (`SIGNATURE_NOT_ALLOWED`,
  model unchanged); re-applying XFDF with the model's own signatures works, and `<delete>` removes one. `applyXfdf(…, { allowNewSignatures: true })`, `openDocument({ xfdf })` and `insertFile` are host-data paths
  that keep signatures as they are: use them only for XFDF and files the host stores for a user, never for what an
  agent wrote. The model is plain data: a host that writes models it
  did not build with these functions checks them itself (`diff().annotations` shows any stamp with `isSignature`), and
  which agent may change what stays the host's policy. The guard covers the signature flag and signing line, not image content: copying a signature's image into an ordinary stamp makes no signature and is outside its scope, so a host that must keep signature images from agents does not expose signature appearances to their tools.
- `signatures(doc, model, { images })` tells whether a document is signed and returns the signatures on it, read-only:
  `signed`, the digital signature fields (`digital`, metadata only, **not verified**) and the handwritten signatures
  (`handwritten`: id, page, box, author, times, the signing line parsed into name, user id and time plus the raw text,
  and a PNG of the signature alone cropped to its box; `images: false` skips the PNGs). A handwritten signature
  embedded with `exportPdf` is reported again after re-opening the PDF; one burned into the page (flattened, burned-in
  stamps) is page content and is not.
- `diff(before, after)` compares two states of one opened document: page ids are generated per `openDocument`, so
  states of two separate opens of the same file differ in every page id and annotation page reference.
- `mutations` are the viewer's pure model changes (annotations, replies, review status, form values, form design, pages,
  bookmarks, attachments, layer visibility); `insertFile` and `attachFile` also register the bytes with the document.
- `exportPdf` defaults to the host save (every page, annotations embedded, the source's title, author and layer state,
  rejected on any warning: `CoreError` `EXPORT_WARNINGS`); `canEmbedAnnotations(doc, model)` tells whether it may
  replace the opened file. An encrypted PDF keeps its protection in every export, flattened too (the password it was
  opened with and its permissions), as the viewer's export dialog and handle write it; a different `protection` for it
  throws `CoreError` `PROTECTION_LOCKED`, as the dialog refuses it. The viewer's host save differs for encrypted PDFs:
  `exportAnnotatedPdf({ burnStamps })`, `exportBurnedIn()` and Flatten annotations… refuse with `CoreError`
  `PROTECTED_PDF` instead of drawing into the file, while the core's `exportPdf` and the handle's `exportPdf` keep the
  source protection. `exportImage` returns an image
  with stamps (`burnStamps`) or all annotations drawn, as `exportBurnedIn()` does.
- Errors are typed (`CoreError` with `code`, `PdfPasswordError`, `XfdfParseError`, `ExportError`, `ImageDecodeError`,
  `ThumbnailTooLargeError`; a damaged PDF throws pdf.js' `InvalidPDFException`, passed through, recognizable by
  `error.name`); recoverable problems come back as `warnings` and nothing is logged.
- Untrusted input: as for `renderThumbnail`, the core runs on the calling thread and a crafted file can keep it busy, so
  servers call it in a worker thread or child process with a timeout. `maxPixels` (default 100 000 000) limits decoded
  images. Images and `renderPage` need the optional dependency `@napi-rs/canvas`. DXF files are not supported.
- Office files (DOCX, PPTX, XLSX) open read-only, as in the viewer: `openDocument` returns an `OfficeDocument`
  (`kind` `office`) with the text a user sees, in `sections` in reading order. DOCX: per page (explicit and Word-rendered
  page breaks; per paragraph or table when there are none), then headers, footers, footnotes and endnotes; table cells
  are separated by tabs. PPTX: per slide, title first, then shape and table text, then the speaker notes (from
  `notesStart`). XLSX: per visible sheet, one line per non-empty cell (`A1`, shown value, `=formula`) and `cells` with
  address, value (shared strings resolved, cached formula results), the text the viewer shows (`locale`, default
  `en-US`) and the formula. `pageText(i)` returns a section's text, `search` matches carry `section`, `cell` and
  `inNotes` (at most `maxMatches`, default 10 000; the result's `truncated` says when there were more), and `outline`
  lists DOCX headings, slide titles or sheet names. There is no model: `model`, `mutations`, XFDF, exports, rendering
  and `signatures` throw `CoreError` `READ_ONLY`. Office files are read without a DOM and without new dependencies;
  `officeLimits` caps the file size (50 MiB), ZIP entries (4000), uncompressed sizes (128 MiB per entry, 384 MiB
  together), the cells of all visible sheets (500 000), the compression ratio (200) and XML nesting (256), with
  `LIMIT_EXCEEDED`; an unset limit keeps its default. A broken file gives `DAMAGED_FILE`, an encrypted or legacy one
  `UNSUPPORTED_FILE`. Text the viewer hides is left out too: hidden DOCX runs (`w:vanish`), hidden PPTX shapes and
  merged-away table cells, hidden sheets. Charts, images and their alternative text, list numbers and bullets are not
  part of the text.

  ```ts
  const doc = await openDocument(bytes, { name: "budget.xlsx", locale: "de-DE" });
  if (doc instanceof OfficeDocument) {
    for (const section of doc.sections) console.log(section.title, section.text);
    const [hit] = await doc.search("Total"); // hit.section, hit.cell, hit.excerpt
  }
  ```

- `npm run test:smoke` imports the built `.`, `./thumbnail` and `./core` in plain Node.js (run after `npm run build`).

## Known limitations

- Digital signatures are listed with their metadata but not cryptographically verified.
- `renderThumbnail` (Node.js) makes no thumbnails of HEIC, CMYK TIFF, DNG raw, Office, DXF or text files, and does not turn a
  TIFF by its orientation tag. The viewer itself opens TIFF only in browsers that decode it (Safari).
- DOCX/PPTX → PDF produces page images (no searchable text); layout fidelity depends on `docx-preview` and
  `@aiden0z/pptx-renderer`. Presentations: no animations, no EMF/WMF vector pictures, linked (non-embedded) media
  is not loaded, embedded fonts are not used in the PDF export.
- DOCX: the `@font-face` families of embedded fonts keep their document names, so they can shadow a host font of
  the same name while the document is shown (cosmetic only).
- XLSX shows the values Excel saved (formulas are not recalculated) and cell formatting (fonts, solid fills,
  borders, alignment, wrapping, merged cells, number formats). Not shown: pictures, charts, comments, conditional
  formatting, pattern and gradient fills, rich text formatting within a cell, headers/footers and repeated print
  titles. Workbooks with more than 500,000 cells to lay out are refused. Number and date formats follow the UI
  language, as Excel follows the system locale.
- DXF → PDF produces one page image. Lines are one pixel wide (no line weights or line types), text uses Noto Sans,
  paper space/layouts, leaders and non-linear dimensions are not shown; WebGL is required. DWG is refused.
- HEIC/HEIF opens only in browsers that decode it natively (Safari). Other browsers show a hint.
- PDF/A export makes the structure and everything the viewer adds conformant; content already in the source
  (e.g. non-embedded fonts) can't be repaired and is reported as a warning.

## Licence

[MIT](LICENSE), copyright Ninox Software GmbH. Third-party packages keep their own licences, see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Contributions need a DCO sign-off, see
[CONTRIBUTING.md](CONTRIBUTING.md).
