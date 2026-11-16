# 0013 — DXF drawings on the client, no DWG

- Status: accepted
- Date: 2026-10-23

## Context

Users asked for a viewer for CAD drawings, in particular AutoCAD DWG. DWG is a closed, undocumented format. The only
browser-capable readers are LibreDWG (GPL-3.0, compiled to WebAssembly, e.g. `@mlightcad/libredwg-web`) and the
commercial ODA Drawings SDK (WebAssembly, ODA membership). DXF, AutoCAD's exchange format, is documented, and every
CAD application can save it. The viewer must stay server-free (ADR 0004) and AGENTS.md requires approval for GPL code
in shipped builds.

## Decision

- Open DXF (ASCII and binary) with `dxf-viewer` 1.0.50 (MPL-2.0, three.js/WebGL), loaded with a dynamic import so
  three.js stays out of the main bundle. Files are recognised by the binary sentinel, the first group codes
  (`0 SECTION`, optionally after a `999` comment) or the `.dxf` extension.
- DWG is not supported and no DWG reader will be added (decided 2026-10-23). DWG files are recognised by their
  version header (`AC1012` … `AC1032`, `AC1.40` … `AC2.10`) and refused with a message that asks the user to save the
  drawing as DXF, instead of the generic "unsupported file type".
- The DXF view is read-only: pan and zoom with mouse, wheel and touch, "fit drawing", and a layer list (with layer
  colour) to show and hide layers. The drawing is shown on white paper with dxf-viewer's colour correction, so white
  entities appear dark.
- Export as PDF, print and "Annotate as PDF" render the visible layers into a second, off-screen viewer and place the
  image on one A3 page (landscape for wide drawings, portrait for tall ones, 10 mm margin), at 200 dpi for PDF and
  150 dpi for print, capped by the GPU's maximum render size. The PDF is built with the DOCX page assembler
  (`assemblePdf`). Like the Office formats (ADR 0003), the PDF contains an image, not vectors.
- DXF reuses the Office view plumbing: `runtime.officeBytes` and `runtime.officeActions`; the top bar and keyboard
  shortcuts route Save and Print through the new `isReadOnlyMode`.

## Consequences

- New dependency `dxf-viewer` with three.js, opentype.js and earcut (about 1.3 MB, loaded on demand). MPL-2.0 is
  file-level copyleft; we ship the files unmodified (see `THIRD_PARTY_NOTICES.md`).
- WebGL is required. Without it the view shows an error.
- Parsing runs on the main thread (no worker yet); large drawings block the UI while they open.
- dxf-viewer's documented gaps apply: lines are drawn one pixel wide (no line weights or line types), text uses the
  bundled Noto Sans (Latin, Greek, Cyrillic) instead of the drawing's fonts, no paper space/layouts, limited MTEXT
  formatting, only linear dimensions, no leaders. In exports thin lines look light at 200 dpi.
- Exported PDFs are one page with the whole model space, not the drawing's layouts or plot settings.
- DWG users convert drawings to DXF in their CAD application.

## Alternatives considered

| Option                                    | Why not                                                                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| LibreDWG in a Web Worker (`libredwg-web`) | Rejected: reads DWG offline and free, but GPL-3.0 in shipped code; large files can exceed WebAssembly memory.                      |
| ODA Drawings inWEB SDK                    | Rejected: best DWG fidelity and offline, but requires a paid ODA membership.                                                       |
| Autodesk Platform Services (APS) viewer   | Cloud conversion: files leave the browser (GDPR, ISO 27001 review), needs a backend and network; breaks offline/standalone builds. |
| Own DXF parser and Canvas 2D renderer     | Full control and no WebGL, but a large amount of format work that dxf-viewer already covers (blocks, hatches, MTEXT, dimensions).  |
