# 0016 — Document versioning host API

- Status: accepted
- Date: 2026-11-07

## Context

Users want to keep versions of the documents they edit in the viewer: create a version with a comment, see the
list, open an old version, compare it with the current document and restore it, and see who created and changed a
document. Where versions live, who may write them and how they are named is the host's business (a host may store them
as record files next to the document); the viewer only offers the UI. Hosts that do not support versioning, and older
hosts, must see no change.

## Decision

- **Host API (all optional):**
  - Prop `versioning?: VersioningHost` with `canWrite`, `list()`, `load(n)`, `create(comment)` and `restore(n)`.
    `list()` returns `VersionEntry` rows, current state first, then archived versions newest first; the host resolves
    user names (`byName`), the viewer shows "Unknown" for an empty one. `load(n)` returns a `VersionContent` (file
    name, bytes, XFDF or null).
  - Prop `documentInfo?: () => Promise<DocumentInfo>` for the information dialog (name, type, size, version, created,
    last modified, current version created).
  - Handle method `markSaved()`: a host that saves during the session (before create or restore) resets the baseline
    of `isChangedSinceOpen()`, `hasStructuralChanges()` and `hostXfdfImported()`.
  - Live-check batch 1: optional `autoVersioning` (Flatten asks whether to keep a version when false), `lock(n, { save })`
    (save pending edits, then lock the stored state), `VersionEntry.thumb` from the handle's `versionThumbnail()`, and
    `confirmStampsNotPermanent(reason, canLock)` after a save that left stamps editable.
  - Absent props hide the features; nothing else changes.
- **UI (PDF and image modes):** "Create version…" in the main menu when `canWrite`; a right-sidebar tab "Versions"
  (persisted tab id `versions`) with Open, Compare and Restore (writers only) per archived version; a confirm dialog
  before restore. The info button sits next to the full-screen toggle in the ribbon, the title bar and the Office,
  DXF and text format bars, so it is available in every mode.
- **Version view:** an opened version is a second `NinoxDocumentViewer` instance (read-only, settings in a memory store seeded
  from the user's, so it never overwrites them). The current instance stays mounted with the `hidden` attribute, so
  unsaved changes, undo history and scroll position are kept. A bar shows "Version k · date · user" with Back to
  current, Restore and Compare.
- **Compare:** the version (left) and the current document (right) side by side, only while the viewer root is at
  least 1024 px wide (measured with a `ResizeObserver`); narrower, compare falls back to the opened version. Both
  panes start in Fit width and page, scroll and zoom independently (the page/zoom sync of the first version was
  removed: page counts can differ). On compare start the current instance keeps its sidebars' open state, zoom mode,
  zoom, tool and ribbon tab in non-persisted state, closes both sidebars and becomes read-only; Exit compare and Back
  to current (also after the fallback) give them back. Both panes hide ribbon, rail, sidebars and tool rows and keep
  their status bar; each has a header label ("Version k · date · user", "Current version · n · date · user"), and the
  version bar keeps only Exit compare and Restore.
- Fit zoom modes skip a view that has no size, so the hidden current instance keeps its zoom.

## Consequences

- The viewer stays storage-agnostic: naming, archiving, pruning, permissions and audit are the host's.
- Two viewer instances run while a version is shown (memory and pdf.js workers for both); they are released when the
  user returns to the current document.
- Keyboard shortcuts belong to the instance that has focus; while a version is opened or compared, Esc returns to the
  current document only when focus is outside the version pane (keys inside it belong to the read-only version
  instance), and the current instance ignores other keys.
- The opened version pane keeps its own full-screen toggle; it full-screens only that pane and hides the version bar.
  In compare the toggle is hidden with the ribbon.
- A reload during compare keeps the closed sidebars and Fit width the user had there (the captured values are not
  persisted).
- The create and restore dialogs stay open (buttons disabled) until the host finished, so no edit can happen between
  the host's export and `markSaved()`.
- Deleting a version is a host call (`remove(n)`, offered when `canDelete`); whether deletion is allowed and who may
  delete stays the host's decision, and the confirm dialog stays open until the host finished, like create and restore.
- Compare has an optional page-anchored scroll sync ("Sync scrolling", off by default): the two panes' controllers are
  paired internally (no public handle change); a page jump moves the other pane to the same page, a scroll moves it to
  the same page and relative position, and a short mark on the follower keeps it from mirroring back.
- Signature images are downscaled on upload (ADR 0004) so they stay small enough for a host-side library store.

## Alternatives considered

- **Swap the document of the one instance:** loses unsaved changes and undo history, or needs a second document
  model in the store.
- **Version list, diff and storage in the viewer:** ties the package to one host's file model; hosts already have
  record files, permissions and change history.
- **Compare as page overlay or diff list:** out of scope (spec non-goal); side by side is enough to see differences.
- **Media query for the 1024 px rule:** the viewer is embedded in host windows and panels, so the root width, not the
  window width, decides.
