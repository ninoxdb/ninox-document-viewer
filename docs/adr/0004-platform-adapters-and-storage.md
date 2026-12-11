# 0004 — Platform adapters and persistent storage

- Status: accepted
- Date: 2026-10-22

## Context

The viewer runs in browsers today; Electron (desktop) and Capacitor (iOS/Android) builds may follow. It has to
remember settings, saved signatures and custom stamps without cookies, and save, open and print files.

## Decision

- Everything that touches the host goes through small interfaces:
  - `PlatformAdapter` (`src/lib/platform/types.ts`): `saveFile`, `pickFiles`, `print`. The browser implementation downloads via an `<a download>` link, picks via a hidden `<input type=file>`, and prints rendered page images from a hidden iframe with `@page` rules.
  - `KeyValueStore` (`src/lib/storage/kvStore.ts`): `get`, `set`, `remove`. The default is IndexedDB (database `ninoxdocumentviewer`); an in-memory store is the fallback when IndexedDB is unavailable.
- Stored data: settings (design, theme, language, author name, sidebar state, zoom mode, tool styles), signature library, stamp library. All values are validated with zod when read, and invalid entries fall back to defaults individually.
- No cookies, no network calls besides loading the viewer's own static assets.
- Signatures and stamps can be exported and imported as a JSON file (`ninoxdocumentviewer-library`, version 1) to move them between browsers.

## Consequences

- Data stays in the user's browser profile. Clearing site data removes it. There is no sync between devices unless the host provides a `KeyValueStore` backed by the host.
- Hosts can pass `storage="memory"` (e.g. kiosk or privacy mode) or their own store, and their own `platform`.
- Data protection: the author name and handwritten signatures are personal data. With the default store they stay
  on the device. A host that passes its own `KeyValueStore` decides where they go (see the amendment below).

## Alternatives considered

- **localStorage:** 5 MB limit and synchronous; signature images can exceed it.
- **Cookies:** excluded by the requirements and unnecessary.
- **Server-side storage in the host:** possible later through a custom `KeyValueStore`; not required for the viewer itself.

## Amendment 2026-11-07 — host-stored signatures and stamps

- A host may pass a `KeyValueStore` that keeps `library:signatures` and `library:stamps` on its server, e.g. a host
  stores them per user on its server with IndexedDB as cache. The viewer is unchanged:
  it reads and writes whole arrays through the store and validates them with zod as before.
- Uploaded signature images are scaled to at most 1200 px on the long edge and re-encoded (JPEG stays JPEG, other
  formats become PNG); a result larger than 512 KB is refused with "Image too large". This keeps items small enough
  for a server store.
- Data protection: handwritten and uploaded signatures are personal data. When the host stores them on its server it
  is responsible for access control (only the user), retention and deletion (e.g. when the user is removed) and for
  documenting the processing; the viewer sends nothing over the network itself.

## Amendment 2026-11-07 — workspace stamps

- New optional prop `workspaceStamps?: { canManage: boolean }`. With it the viewer also reads and writes the storage key
  `library:workspace-stamps`, a list shared by the host's workspace (e.g. once per team on the host's server, written
  by workspace admins only). Without it the key is never read and everything behaves as before.
- Scope lives in the list, not in the item or the library file: library files stay `ninoxdocumentviewer-library` v1 with
  `kind: "stamps"`, so a file exported from either list imports anywhere. With `canManage` the export asks for the set
  ("My stamps" or "Workspace stamps") and the import for the target ("Only me" or "Workspace"). An imported item whose id
  exists in the other list gets a new id, so no id is in both lists.
- The host's store may reject a write of `library:workspace-stamps` (no permission, server unreachable).
  `saveLibrary` then shows an error toast, reloads the list from the store and resolves `false`; after a successful
  write it reloads the list too, because the host merges the change into the current shared list (another admin may
  have changed it). Writes of the user's own lists keep their previous behaviour.
- Signatures never get a scope: they are personal data of one user.
