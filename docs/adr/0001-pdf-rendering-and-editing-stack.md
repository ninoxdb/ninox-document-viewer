# 0001 — PDF rendering and editing stack

- Status: accepted
- Date: 2026-10-22

## Context

A host application embeds a commercial PDF viewer SDK for PDFs. It is to be replaced by our own viewer that

- uses only open-source libraries that may ship in a closed-source commercial product,
- runs fully in the browser (also later inside Electron or an iOS/Android web container),
- renders all common PDFs including encrypted ones and PDF/A-3 with attachments,
- creates, edits and saves annotations and form fields, rearranges pages, and exports PDF (including PDF/A), PNG and JPEG.

No single permissively licensed library does rendering _and_ writing well.

## Decision

- **Rendering:** [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`, Apache-2.0). Canvas rendering, text layer for selection and search, outline, attachments, passwords, form and annotation data.
- **Writing:** [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) (MIT), a maintained fork of pdf-lib. On top of pdf-lib it adds decryption on load, `encrypt()` (AES-256/AES-128/RC4), `convertToPDFA()` and AFRelationship for attachments.
- **Fonts for exported text:** Noto Sans/Serif/Sans Mono WOFF files from `@fontsource` (SIL OFL 1.1), embedded through `@pdf-lib/fontkit` (MIT). The exporter never uses the non-embedded standard 14 fonts, so output looks the same everywhere and can be PDF/A.
- **UI:** React 19 (MIT) with a per-instance zustand store (MIT) and lucide icons (ISC).

The viewer keeps its own document model (see ADR 0002). pdf.js only displays the source page content; annotations and form fields that the viewer understands are imported into the model, stripped from the PDF that pdf.js renders (so they are not drawn twice), drawn as SVG/HTML overlays, and written back by the exporter with fresh appearance streams.

## Consequences

- Two PDF parsers are loaded (pdf.js in a worker, pdf-lib on the main thread). Opening a file with annotations parses it with both; files without annotations only with pdf.js.
- Annotation types pdf.js can render but the model doesn't support (links, file attachment icons, 3D, redactions, …) stay in the PDF and keep being rendered by pdf.js. They survive export unchanged.
- Every annotation we write has an `/AP /N` appearance stream, so other viewers (Acrobat, Preview, browsers) show the same thing.
- Bundle: about 640 KB gzip for the library plus the pdf.js worker (1.3 MB, separate file) and lazily loaded fonts and DOCX renderer.

## Alternatives considered

| Option                                                           | Why not                                                                                                                                                                                            |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep the commercial SDK / switch to Nutrient (PSPDFKit) or Foxit | Commercial licences; the goal is to remove that dependency.                                                                                                                                        |
| MuPDF.js                                                         | AGPL-3.0; not usable in closed-source shipping code without a commercial licence.                                                                                                                  |
| PDFium compiled to wasm (e.g. EmbedPDF)                          | Promising and MIT/BSD, but a large wasm binary, a younger JS API, and we would still need our own XFDF, PDF/A and form logic. Worth re-evaluating if rendering fidelity issues with pdf.js appear. |
| pdf.js annotation editor (`AnnotationEditorLayer`)               | Supports only free text, ink, stamp and highlight, and saves through pdf.js' own writer. Not enough for shapes, forms, page operations, XFDF or PDF/A.                                             |
| Upstream `pdf-lib`                                               | Unmaintained since 2021; no encryption, no decryption.                                                                                                                                             |
