# 0002 — Document model, coordinates and undo

- Status: accepted
- Date: 2026-10-22

## Context

The viewer edits annotations, form fields, page order and rotation, bookmarks and attachments, and must
import/export the same data as PDF and as XFDF in the format the host stores. Undo/redo has to cover every change. The UI must be
able to show several viewers on one page (a host may show documents in records), so no global state.

## Decision

- `src/lib/model/types.ts` defines a plain, serializable `DocumentModel`: pages (with their source and user rotation), annotations, form widgets, form values by field name, user bookmarks and user attachments. Binary data (file bytes, images) lives in a separate source registry (`ViewerRuntime`), referenced by key.
- All geometry is stored in **PDF user space of the unrotated page** (y up, points). XFDF and PDF use the same space, so import and export need no conversion. Screen conversion happens only in the view (`src/lib/geometry.ts`).
- Page operations are virtual: reordering, deleting, rotating and inserting pages from other PDFs or images only change `pages`. The exporter assembles the real PDF.
- Changes are pure functions `(doc) => doc` (`src/lib/model/mutations.ts`). The store keeps an immutable history of snapshots (max. 100). Drags update the present state without recording and commit one undo step at the end.
- One zustand store, one runtime and one controller per `<NinoxDocumentViewer>` instance.

## Consequences

- Undo is simple and exact, and snapshots share unchanged arrays, so memory grows only with what changed.
- Annotations imported from a PDF are replaced on export, so edits to them are written correctly; the importer records their pdf.js ids for that.
- Business logic in `src/lib` has no React or DOM dependency and is unit-tested in Node.

## Alternatives considered

- **Mutating the PDF with pdf-lib on every edit:** slow for large files and makes undo hard.
- **Command-based undo (inverse operations):** more code per operation and easy to get wrong; snapshots are cheap enough here.
- **Screen coordinates in the model:** would need conversion on every zoom and rotation and break XFDF compatibility.
