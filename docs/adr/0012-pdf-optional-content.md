# 0012 — PDF layers (optional content)

- Status: accepted
- Date: 2026-10-23

## Context

Plans, drawings exported from CAD and many technical PDFs carry layers (optional content groups, OCGs). The viewer
rendered them in their default state with no way to change it. Users want to show and hide layers, and the choice
should also apply when they print or export the document.

## Decision

- Read the layers with pdf.js (`getOptionalContentConfig()`), once per PDF source, in `ViewerRuntime`. The layer
  tree (`/Order` with labels and nesting), names, default visibility and radio-button groups are described by pure
  functions in `src/lib/pdf/layers.ts` and kept in the store (`layers`).
- The user's changes are part of the document model (`DocumentModel.layerVisibility`, by source key and pdf.js group
  id). Toggling a layer is undoable and marks the document as changed, like bookmarks. Only changed layers are stored.
- Rendering: page canvases and thumbnails pass the source's config with the changes applied
  (`optionalContentConfigPromise`). Showing a layer of a radio-button group hides the others.
- Export (`src/lib/export/layers.ts`): `/OCProperties /D` is rewritten with explicit `/ON` and `/OFF` lists, so the
  file opens with the layers the user saw. `/ViewState` and `/PrintState` of changed layers are removed, because
  pdf.js applies them on top of `/D` and Acrobat does so through `/AS`, which would undo the choice. Layers of
  inserted PDFs are added to `/OCGs`, and their `/Order` is appended under a label with the file name. Nothing is
  rewritten when the user changed nothing and no other PDF with layers was inserted.
- Print and image export rasterize the exported PDF, so they follow the same state without extra code.
- The Layers tab in the left panel only appears when an open PDF has layers.

## Consequences

- No new dependency.
- PDF/A-1 forbids optional content. The existing `PDFA_SOURCE_OPTIONAL_CONTENT` warning now says that viewers show
  hidden layers in such files.
- Visibility expressions (`/VE`) and `/OCMD` policies are evaluated by pdf.js as before; the panel lists only groups.
- Alternate configurations (`/Configs`) and `/Locked` groups are not offered in the panel.

## Alternatives considered

| Option                                       | Why not                                                                                         |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| View-only toggles (not stored, not exported) | The user wants print and export to match the screen.                                            |
| Keep layer state outside the model (no undo) | Export reads the model; a second state path would have to be threaded through export and print. |
| Remove hidden content from the export        | Loses the layers for the recipient; the file stays editable in other viewers this way.          |
