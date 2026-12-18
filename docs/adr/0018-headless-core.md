# 0018 — Headless core for PDF and images

- Status: accepted
- Date: 2026-12-15

## Context

Hosts want AI agents working in their client to use the viewer's document features — read, annotate, comment, fill,
export, render — on the host's server, without a browser, with the same results the viewer gives a user. Until now
these features were reachable only inside the React viewer: opening a PDF into a `DocumentModel`, applying and writing
XFDF, and the host save lived in the viewer's controller, XFDF needed `DOMParser`, and the only font provider for Node
was a test fixture. The host owns the agent tools, permissions, storage and versions (ADR 0016); the package should
provide the document logic.

## Decision

- A new entry `@ninox/ninox-document-viewer/core` (`src/core.ts`), an ES module for Node.js without React or DOM, built
  like `./thumbnail` (`vite build --mode node`, shared chunks in `dist/lib/node`, dependencies stay imports).
- **Scope: PDF and images.** `openDocument` (model, page text, search with text quads, outline, attachments, layers,
  signature fields, password handling, stored XFDF), `applyXfdf`/`toXfdf`, `exportPdf` (the host save by default; also
  flatten, burn stamps, exclude, page selection, PDF versions, PDF/A, protection), `exportImage` (an image with stamps
  or all annotations drawn), `canEmbedAnnotations`, `renderPage`, `insertFile`, `attachFile`, the model `mutations`,
  `create` factories and `diff`.
- **One implementation.** The controller calls the same functions (`src/lib/core/loadPdf.ts`, `xfdf.ts`, `export.ts`,
  `pdfExtras.ts`) for opening, XFDF import and export, the host save and `canEmbedAnnotations`; only the pdf.js setup,
  fonts and rasterizer differ per environment and are passed in. An agent's save and a user's save produce the same file.
- **XFDF without `DOMParser`**: a small XML reader (`src/lib/xfdf/xml.ts`, no new dependency) covers exactly what the
  XFDF reader uses. A DOCTYPE with an internal subset is refused, so uploaded XFDF cannot declare entities. The ADR 0005
  round-trip tests also run in a Node environment.
- **Fonts**: `nodeFontProvider` reads the bundled `@fontsource` files the export already maps (moved from the test
  fixtures into the package).
- **Rendering**: `renderPage` exports the page in memory with annotations and form values flattened and renders it with
  the `renderThumbnail` renderer (`@napi-rs/canvas`, optional dependency, loaded only when an image is decoded or a page
  rendered). Office and DXF rendering stay browser-only.
- **No handwritten signatures from the core** (owner decision). A signature is the user's act through the viewer's
  signature dialog. The `create` factories have no signature or signing line factory; every stamp they make has
  `isSignature: false`. The core's `mutations.addAnnotations`, `insertPages` and `updateAnnotation` throw
  `CoreError("SIGNATURE_NOT_ALLOWED")` when they would add a signature or a signing line, or change or remove one.
  Signatures already in a document are read, moved, resized, deleted and written back unchanged. XFDF is what an agent
  most likely writes, so `applyXfdf` refuses a signature or signing line the model does not have yet, and an existing
  signature re-sent without its flag or signing line, with the same error and no change; re-applying XFDF with the
  model's own signatures works, and `<delete>` removes one. Host data is the exception: the host
  opts in with `applyXfdf(…, { allowNewSignatures: true })` for XFDF it stores for a user, `openDocument({ xfdf })`
  and `insertFile` keep the signatures of stored XFDF and files, and the viewer's own XFDF import (sidecar, a file the
  user opens) passes the opt-in, so its behaviour is unchanged. The core may create
  signature _fields_ for a user to sign. The model stays plain data, so a host that accepts models from elsewhere checks
  them (`diff`), and which agent may do what remains the host's policy. The guard covers the signature flag and signing line, not image content: copying a signature's image into an ordinary stamp makes no signature and is outside its scope, so a host that must keep signature images from agents does not expose signature appearances to their tools.
- **Reading signatures** (owner request). `signatures(doc, model)` answers "is this document signed" in one call:
  the digital signature fields (metadata only, not verified) and the handwritten signatures with their parsed signing
  line and a PNG of each, drawn by the export on a blank page the size of the signature's box and rendered like
  `renderPage`. Read-only; it creates nothing. Signatures embedded by `exportPdf` keep their flag and signing line
  when the PDF is opened again; signatures burned into the page are page content and are not reported.
- **Authorship required.** Factories that create annotations or replies, and the core's `mutations.addReply`, take
  `author` and `authorId` and throw `CoreError("AUTHOR_REQUIRED")` without them, so ownership rules and "Clear all comments" keep working and hosts can
  mark agent-written content.
- **Typed errors, returned warnings.** `CoreError` with a `code`; `PdfPasswordError`, `XfdfParseError`, `ExportError`,
  `ImageDecodeError`, `ThumbnailTooLargeError` and pdf.js' `InvalidPDFException` (a damaged PDF; `error.name`) pass
  through. Recoverable problems are returned (`warnings`), never logged.
- **Functional state.** Models in, models out; no undo history, no view state. `diff(a, b)` reports every change of the model by
  value (annotations and their stacking order, replies, form values, form fields, pages and their order, bookmarks,
  attachments, layer visibility) and whether it is structural (pages, attachments, form fields), which in the viewer needs `structuralSave` and its
  confirmations. Page ids are generated per `openDocument`, so `diff` compares states of one opened document, not two
  separate opens of the same file.

## What stays in the host

Storage of files, XFDF and versions; locks, retention and permissions; which user or agent may do what; tool
definitions and their exposure to agents (for example through MCP); confirmation of structural changes; resolving
`@` mentions to users and notifying them.

## Untrusted input

Hosts run the core on uploaded files on a server. As for `renderThumbnail`: parsing, export and rendering run on the
calling thread, and a crafted file can keep it busy for long, so servers call the core in a worker thread or child
process with a timeout. `maxPixels` (default 100 000 000) limits decoded images, checked on the header; pdf.js runs
without XFA.

## Consequences

- `src/lib/core` is pure logic plus Node-only modules (`document.ts`, `pdfjs.node.ts`, `fonts.node.ts`); it is covered
  by unit tests in the Node environment (ADR 0006).
- `scripts/smoke-node.mjs` imports the built `.`, `./thumbnail` and `./core` by package name in plain Node; CI runs it
  after the build.
- Differences to the viewer, by design: `exportImage` draws transparent pixels of a PNG white; text quads place characters
  by the glyph widths of simple fonts, as the viewer's text layer does, and interpolate by character count only where
  those are unknown (composite and Type 3 fonts, remapped encodings, characters outside Latin-1); page text of image pages is empty (no OCR).

## Alternatives considered

- **`@xmldom/xmldom` for XFDF:** a new runtime dependency for a few hundred lines of parsing; the XFDF subset is small and
  well tested.
- **Running the viewer headless (jsdom or a headless browser):** heavy, slow and fragile on servers; drags React and the
  UI into a server process.
- **A separate package:** would duplicate the model and the export, or need the same refactor anyway; one package keeps
  the viewer and the core on the same version.
- **Tool definitions (MCP) in the package:** couples the package to one protocol and to host permissions; tools are the
  host's.

## Addendum: Office files, read-only (2026-12-17, #76)

Agents could not read DOCX, PPTX or XLSX through the core, while a user reads them in the viewer. `openDocument` now
detects them by content (the viewer's `classifyOoxmlContainer`) and returns an `OfficeDocument` (`kind` `office`), a
subclass of `CoreDocument`, so existing callers keep their types and `pageText` and `search` work the same way.

- **Read-only, as in the viewer.** The document has text, search and outline, and no model: `model`, `sources` and the
  other export inputs throw `CoreError("READ_ONLY")`, so every mutation, XFDF function, export and `renderPage` refuses;
  `openDocument({ xfdf })` and `signatures` too (the core reads no Office signatures, so "not signed" would be wrong). Office rendering stays browser-only, as decided above.
- **Sections in reading order** instead of pages: DOCX per page between explicit and Word-rendered breaks (the viewer
  breaks pages there too; it splits pages taller than the paper further, the core does not), or per paragraph or table
  without breaks, then headers, footers, footnotes and endnotes; PPTX per slide with speaker notes; XLSX per visible
  sheet with cells (A1 address, value, the text the viewer's number formatter shows, formula; shared formulas are moved
  to each cell). Search matches keep the PDF shape (`pageIndex` and `pageId` are the section's, `quadPoints` empty) and
  add `section`, `cell` and `inNotes`. Search is linear in the text and the hits (each sheet's line starts are walked
  once) and returns at most `maxMatches` hits (default 10 000) with `truncated`.
- **No DOM, no new dependency.** ZIP entries are read with `fflate`'s streaming inflater, XML with the core's reader
  (`src/lib/xfdf/xml.ts`, now with a `maxDepth` option and `XmlDepthError`), and the XLSX number formatter is the
  viewer's. Scanners are linear; formula references are moved by a single pass without regular expressions.
- **Limits** (`officeLimits`): file 50 MiB, 4000 entries, 128 MiB per entry and 384 MiB together (declared sizes,
  checked before inflating) and 500 000 cells in the visible sheets, as the viewer; the compression ratio 200 for
  entries over 1 MiB and XML depth 256 are the core's own (the viewer has neither). Cells are counted on the sheet's
  text before anything is built, and sheets are then parsed one row at a time, so memory follows the cells read. An
  unset or non-numeric limit keeps its default; it never turns a check off.
  Inflating stops as soon as an entry produces more than its header declares, so a lying header cannot make the core
  inflate a ZIP bomb. Violations throw `LIMIT_EXCEEDED`; broken archives or XML `DAMAGED_FILE`; encrypted entries and
  legacy files `UNSUPPORTED_FILE`. The untrusted-input rule above (worker thread or child process with a timeout) still
  applies.
- Not part of the text, by design: charts, images and their alternative text, list numbers and bullets, and comments.
  Text the viewer hides is left out: hidden sheets, DOCX runs with `w:vanish` (direct formatting; a character style's
  `vanish` is not followed), PPTX shapes, groups and frames with `cNvPr hidden`, and table cells merged away
  (`hMerge`/`vMerge` `1` or `true`).
