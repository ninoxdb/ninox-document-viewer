# Integrator guide

For developers who embed NinoxDocumentViewer in their own product ("the host"). It covers installing, rendering,
every prop, the handle API, saving, the host callbacks, styling, security and limits. What the people using the
viewer see is in the [user guide](user-guide.md).

The viewer is a React component and runs entirely in the browser. It sends nothing over the network itself: the host
hands it file bytes and gets bytes, XFDF or callbacks back. Storage, permissions, versions and audit stay in the
host.

## Contents

- [Install](#install)
- [Serve the static assets](#serve-the-static-assets)
- [Render the viewer (React)](#render-the-viewer-react)
- [Render the viewer without React: `mountViewer`](#render-the-viewer-without-react-mountviewer)
- [Props](#props)
- [Handle API](#handle-api)
- [Saving](#saving)
- [Host callbacks](#host-callbacks)
- [XFDF round trip](#xfdf-round-trip)
- [Supported file types](#supported-file-types)
- [UI languages](#ui-languages)
- [Styling and CSS](#styling-and-css)
- [Storage and platform adapters](#storage-and-platform-adapters)
- [Thumbnails in Node.js](#thumbnails-in-nodejs)
- [Browser support](#browser-support)
- [Security notes](#security-notes)
- [Limits and known limitations](#limits-and-known-limitations)
- [Troubleshooting](#troubleshooting)

## Install

```sh
npm install @ninox/ninox-document-viewer
```

- React and React DOM (18 or later) are peer dependencies, so the viewer uses the host's React.
- The package is an ES module. Its entries are `@ninox/ninox-document-viewer` (viewer, `mountViewer`, XFDF and
  export helpers), `@ninox/ninox-document-viewer/thumbnail` (Node.js thumbnails, no React) and
  `@ninox/ninox-document-viewer/style.css`.
- The optional dependency `@napi-rs/canvas` is only used by the thumbnail entry in Node.js. npm installs it by default;
  browser builds never load it.

Sizes of the 0.3.1 build (`npm run build:lib`, measured on `main` at b84d76b): `ninoxdocumentviewer.js` 2.5 MB,
`ninoxdocumentviewer.css` 0.6 MB, `dist/lib/assets/` 2.5 MB (pdf.js worker, export fonts), `dist/lib/pdfjs/` 3.7 MB.
Office, DXF, text editor and code-language parts are separate chunks that load only when such a file is opened.

## Serve the static assets

The package ships files that must be reachable by URL:

| Folder             | Contains                                          | How to serve                                                 |
| ------------------ | ------------------------------------------------- | ------------------------------------------------------------ |
| `dist/lib/assets/` | pdf.js worker, fonts used by the PDF export       | next to `ninoxdocumentviewer.js` (bundlers do this for you)  |
| `dist/lib/pdfjs/`  | CMaps, standard fonts, wasm decoders, ICC profile | copy to a public path and pass that path as `pdfjsAssetsUrl` |

```sh
# example: copy into your public folder
mkdir -p public/ndv
cp -r node_modules/@ninox/ninox-document-viewer/dist/lib/pdfjs public/ndv/pdfjs
```

Without `pdfjsAssetsUrl` the viewer looks for the assets at `pdfjs/`, relative to the page. If they are not there,
PDFs that need them (non-embedded standard fonts, CJK CMaps, some image codecs) can render wrongly. Instead of the
prop you can call `setPdfjsAssetsUrl(url)` once at start-up.

## Render the viewer (React)

Give the viewer a container with a height; it fills it.

```tsx
import { NinoxDocumentViewer } from "@ninox/ninox-document-viewer";
import "@ninox/ninox-document-viewer/style.css";

export function Preview({ bytes }: { bytes: Uint8Array }) {
  return (
    <div style={{ height: "100vh" }}>
      <NinoxDocumentViewer
        file={{ bytes, name: "invoice.pdf" }}
        design="modern"
        pdfjsAssetsUrl="/ndv/pdfjs/"
      />
    </div>
  );
}
```

- `file.bytes` is a `Uint8Array` or `ArrayBuffer`. The viewer detects the file kind from the content first (PDF and
  image signatures) and from the name second (DOCX, PPTX, XLSX, DXF, XFDF and text extensions), so give the real file
  name.
- Changing `file` opens the new document. While `file` is set, the host owns the document: the user cannot open
  another file.
- Without `file` the viewer shows its start page (drop zone, Open file, optional `samples`).
- Each viewer instance has its own state; several can be mounted on one page.

## Render the viewer without React: `mountViewer`

For Angular, Vue or plain TypeScript hosts:

```ts
import { mountViewer } from "@ninox/ninox-document-viewer";
import "@ninox/ninox-document-viewer/style.css";

const viewer = mountViewer(element, {
  file: { bytes, name: "scan.png" },
  locale: "de",
  pdfjsAssetsUrl: "/ndv/pdfjs/",
});
const handle = await viewer.ready; // the handle API below
viewer.update({ file: { bytes, name: "scan.png" }, locale: "de", readOnly: true }); // replaces all props
viewer.destroy(); // unmounts and releases workers
```

`mountViewer` still needs React and React DOM installed (they are peer dependencies); the host code does not use them.
`update` replaces the props, it does not merge them, so pass the full set each time.

## Props

All props are optional. Set them on `<NinoxDocumentViewer>` or pass them to `mountViewer`. Types are exported as
`NinoxDocumentViewerProps`.

### Document

| Prop               | Type                                                         | Default | What it does                                                                                                                                        |
| ------------------ | ------------------------------------------------------------ | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file`             | `{ bytes: Uint8Array \| ArrayBuffer; name: string } \| null` | none    | Document to open. While set, the user cannot open other files.                                                                                      |
| `xfdf`             | `string`                                                     | none    | XFDF annotations imported right after `file` opens (for example stored by the host next to the PDF).                                                |
| `readOnly`         | `boolean`                                                    | `false` | View, search, print and export only: no annotation, form, page or text edits. Stored and embedded annotations are still shown.                      |
| `samples`          | `{ name: string; url: string }[]`                            | none    | Documents offered on the start page (demo use).                                                                                                     |
| `onPickFile`       | `(file: { name; bytes; type }) => void \| Promise<void>`     | none    | Upload mode, only without `file`: files the user opens or drops go to the host instead of being opened. See [Upload mode](#upload-mode-onpickfile). |
| `onDocumentChange` | `(doc: DocumentModel) => void`                               | none    | Called after every document change; use it for a dirty flag.                                                                                        |

### User and collaboration

| Prop       | Type                             | Default | What it does                                                                                                                                  |
| ---------- | -------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `author`   | `string`                         | none    | Name stored on new annotations and replies. While set, the name in the settings is read-only.                                                 |
| `authorId` | `string`                         | none    | Host user id stored on new annotations and replies (XFDF and the PDF key `/NdvAuthorId`); decides which comments are the user's own.          |
| `users`    | `{ id: string; name: string }[]` | none    | People who can be mentioned: typing `@` in a comment opens a picker, and the comments filter "Mentions me" lists comments that name `author`. |

### Look and layout

| Prop                 | Type                                         | Default               | What it does                                                                                                                                       |
| -------------------- | -------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `design`             | `"classic" \| "modern"`                      | user setting          | Forces a design and hides the choice in the settings.                                                                                              |
| `theme`              | `"light" \| "dark" \| "system"`              | user setting          | Forces a theme and hides the choice in the settings.                                                                                               |
| `titleBar`           | `boolean`                                    | `true`                | `false` hides the title bar for hosts with their own. Open, save, print and settings move to a main menu (burger button, top left).                |
| `ribbon`             | `boolean`                                    | `true`                | `false` hides the ribbon: no tools, main menu or side panels. Pages, status bar, the search shortcut and form filling keep working.                |
| `titleBarColor`      | `{ background: string; foreground: string }` | design colours        | CSS colours for the title bar and ribbon head in both themes.                                                                                      |
| `appName`            | `string`                                     | "NinoxDocumentViewer" | Product name above the file name in the title bar.                                                                                                 |
| `className`          | `string`                                     | none                  | Extra class on the viewer root (`.ndv`).                                                                                                           |
| `openAction`         | `{ label: string; onSelect: () => void }`    | none                  | An icon button directly before Full screen; `label` is its name and tooltip.                                                                       |
| `onFullscreenChange` | `(fullscreen: boolean) => void`              | none                  | Shows the full-screen toggle (also where the browser has no Fullscreen API; the host then makes the viewer fill the window) and reports the state. |

### Language

| Prop            | Type      | Default | What it does                                                                                          |
| --------------- | --------- | ------- | ----------------------------------------------------------------------------------------------------- |
| `locale`        | `string`  | none    | Default UI language as any BCP 47 tag (`de`, `es-MX`), used until the user picks one in the settings. |
| `languageFixed` | `boolean` | `false` | Only `locale` counts: the settings hide the language field; a stored choice is ignored but kept.      |

### Saving, printing and closing

| Prop                 | Type                                                                      | Default | What it does                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `allowSave`          | `boolean`                                                                 | `true`  | Offers Save as / Export and download actions.                                                                                |
| `allowPrint`         | `boolean`                                                                 | `true`  | `false` hides Print, blocks Ctrl/Cmd+P and PNG/JPEG export. A UI control, not a security boundary.                           |
| `onSave`             | `() => Promise<void>`                                                     | none    | Host save without closing, for PDFs and images. See [Saving](#saving).                                                       |
| `onSaveText`         | `(bytes: Uint8Array) => Promise<void>`                                    | none    | Host save for text files, with the text encoded like the opened file.                                                        |
| `structuralSave`     | `boolean`                                                                 | `false` | The host saves page, attachment and form changes by replacing the PDF. Without it, a host `file` keeps those tools disabled. |
| `onClose`            | `() => void`                                                              | none    | Shows a close button; Escape calls it when nothing else uses the key.                                                        |
| `saveOnClose`        | `boolean`                                                                 | `false` | The host saves when it gets `onClose`. Shows the setting "When closing with unsaved changes".                                |
| `onDiscard`          | `() => void`                                                              | none    | Close without saving. With `saveOnClose` the viewer asks Save / Don't save / Cancel and offers "Close without saving…".      |
| `onDownloadOriginal` | `() => void`                                                              | none    | Adds "Download original" to the main menu or title bar.                                                                      |
| `onFlatten`          | `(bytes: Uint8Array, options: { keepVersion: boolean }) => Promise<void>` | none    | Offers "Flatten annotations…" for PDFs and images. See [Host callbacks](#host-callbacks).                                    |
| `onProtect`          | `(bytes: Uint8Array) => Promise<void>`                                    | none    | Offers "Protect document…" for PDFs. See [Host callbacks](#host-callbacks).                                                  |

### Host services

| Prop              | Type                                                         | Default   | What it does                                                                                                       |
| ----------------- | ------------------------------------------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------ |
| `pdfjsAssetsUrl`  | `string`                                                     | none      | Base URL of the pdf.js assets (`cmaps/`, `standard_fonts/`, `wasm/`, `iccs/`).                                     |
| `storage`         | `KeyValueStore \| "memory"`                                  | IndexedDB | Where settings, signatures and stamps are kept. See [Storage](#storage-and-platform-adapters).                     |
| `platform`        | `PlatformAdapter`                                            | browser   | Save, pick, print and open-link services, for Electron or Capacitor shells.                                        |
| `versioning`      | `VersioningHost`                                             | none      | Versions tab, create, open, compare, restore, delete, upload, lock. See [Versioning](#versioning-host-adr-0016).   |
| `documentInfo`    | `() => Promise<DocumentInfo>`                                | none      | Source of the "Document information" dialog. Without it PDFs show name, type, size and protection from the viewer. |
| `signingLine`     | `{ mode: "optional" \| "always"; userName; userId; label? }` | none      | Signing line under new handwritten signatures. See [Host callbacks](#host-callbacks).                              |
| `workspaceStamps` | `{ canManage: boolean }`                                     | none      | Shared stamps under the storage key `library:workspace-stamps`; `canManage` may create, delete, export and import. |
| `libraryOnServer` | `boolean`                                                    | `false`   | The host stores signatures and stamps; only changes the storage hint in the settings.                              |

A full example with most host props:

```tsx
<NinoxDocumentViewer
  file={{ bytes, name: "contract.pdf" }}
  xfdf={storedXfdf}
  locale={hostLocaleFor("en", navigator.languages)}
  languageFixed
  author={user.name}
  authorId={user.id}
  users={[{ id: "u-7", name: "Ben Ortiz" }]}
  titleBar={false}
  titleBarColor={{ background: "#0b5fff", foreground: "#ffffff" }}
  appName="Acme Files"
  storage={serverStore}
  versioning={versions}
  documentInfo={info}
  signingLine={{ mode: "optional", userName: user.name, userId: user.id }}
  onFlatten={async (pdf) => api.replaceFile("doc-1", pdf)}
  onProtect={async (pdf) => api.replaceFile("doc-1", pdf)}
  onClose={() => closePanel()}
/>
```

## Handle API

Keep a ref (`useRef<NinoxDocumentViewerHandle>(null)`) or use `await viewer.ready` from `mountViewer`.

| Method                                       | Returns                        | What it does                                                                                                                                                                          |
| -------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open(file)`                                 | `Promise<void>`                | Opens a PDF, image, DOCX, PPTX, XLSX, DXF, text or XFDF file (`{ bytes: Uint8Array; name }`).                                                                                         |
| `importXfdf(xfdf)`                           | `void`                         | Imports XFDF into the open document.                                                                                                                                                  |
| `exportXfdf()`                               | `string`                       | Current annotations and field values as XFDF.                                                                                                                                         |
| `exportXfdfWithoutStamps()`                  | `string`                       | `exportXfdf()` without stamps and signatures (after they were burned into an image).                                                                                                  |
| `exportPdf(options?)`                        | `Promise<Uint8Array>`          | Builds a new PDF. Defaults: PDF 1.7, all pages, annotations `include`, forms not flattened, no protection. See below.                                                                 |
| `exportAnnotatedPdf({ burnStamps? })`        | `Promise<Uint8Array>`          | The opened PDF with all annotations embedded (stable `/NM` ids), title, author and layer state kept. Rejects on any export warning. `burnStamps` draws stamps and signatures in.      |
| `exportBurnedIn()`                           | `Promise<Uint8Array>`          | The opened document with stamps and signatures drawn in: PDF, or an image in its own format and pixel size.                                                                           |
| `exportText()`                               | `Uint8Array`                   | Edited text encoded like the opened text file; empty for other files.                                                                                                                 |
| `isChangedSinceOpen()`                       | `boolean`                      | Whether the document differs from what `file` (and `xfdf`) opened. Layer visibility does not count; exporting does not reset it.                                                      |
| `hasXfdfContent()`                           | `boolean`                      | Whether `exportXfdf()` holds an annotation, a field value or a `<delete>` record.                                                                                                     |
| `hasStructuralChanges()`                     | `boolean`                      | Whether pages, attachments or form fields differ from the opened document. Undoing back clears it.                                                                                    |
| `canEmbedAnnotations()`                      | `Promise<boolean>`             | Whether `exportAnnotatedPdf()` can replace the opened file: not encrypted (also not owner-password only), no signed signature fields, pages unchanged, every annotation reproducible. |
| `isViewerOutput()`                           | `boolean`                      | Whether the opened PDF was written by this viewer (Info `Producer` is `NinoxDocumentViewer`).                                                                                         |
| `hostXfdfImported()`                         | `boolean`                      | Whether the `xfdf` prop was empty or imported without error or warning. False until `file` finished opening.                                                                          |
| `markSaved()`                                | `void`                         | Call after a host save during the session: resets `isChangedSinceOpen()`, `hasStructuralChanges()` and `hostXfdfImported()`.                                                          |
| `versionThumbnail()`                         | `Promise<string \| undefined>` | Page 1 as a `data:image/jpeg;base64,…` string (longest side 96 px, at most 6 000 characters) for the version list.                                                                    |
| `confirmStampsNotPermanent(reason, canLock)` | `Promise<"lock" \| "close">`   | After a save that left stamps editable, tells the user why and offers "Lock this version". Resolves without a dialog unless the user's setting is "Ask each time".                    |
| `getDocument()`                              | `DocumentModel \| null`        | Current document model (pages, annotations, fields).                                                                                                                                  |
| `store`                                      | `ViewerStore`                  | The internal state store, for advanced integrations. Not a stable API.                                                                                                                |

`exportPdf` options (`Partial<PdfExportOptions>`):

```ts
await handle.exportPdf({ annotations: "flatten" }); // draw annotations into the pages
await handle.exportPdf({ version: "PDF/A-2b", pageIndices: [0, 2] }); // pages 1 and 3 as PDF/A-2b
await handle.exportPdf({
  version: "1.7",
  protection: {
    userPassword: "", // empty: opens without a password
    ownerPassword: "<PERMISSIONS_PASSWORD>",
    permissions: {
      printing: "highResolution",
      copying: false,
      modifying: false,
      annotating: true,
      fillingForms: true,
      contentAccessibility: true,
      documentAssembly: false,
    },
  },
});
```

- `version`: `"1.4"` to `"2.0"`, `"PDF/A-1b"`, `"PDF/A-2b"`, `"PDF/A-3b"`. PDF/A cannot be encrypted, and PDF 1.4 is
  refused with protection; use 1.5 or later.
- `annotations`: `"include"` (editable), `"flatten"`, `"exclude"`, or `"burnStamps"` (stamps and signatures drawn in,
  the rest editable).
- `flattenForms`, `title`, `author`.
- The export throws `ExportError` when it cannot build the file.

## Saving

The viewer never stores anything on its own. Pick the save model that fits your storage:

1. **XFDF next to the file (default, non-destructive).** Keep the original file untouched and store the annotations
   and form values as XFDF. Pass them back in with the `xfdf` prop.
2. **Annotations embedded in the PDF.** If `await canEmbedAnnotations()` is true, `exportAnnotatedPdf()` returns the
   same PDF with the annotations inside, so other PDF tools see them.
3. **Structural changes.** Page operations (reorder, rotate, delete, insert), attachments and form design change the
   PDF itself. A host with a `file` must opt in with `structuralSave` and then store `exportAnnotatedPdf()` as the new
   file when `hasStructuralChanges()` is true. The viewer confirms with the user before changes that invalidate
   signatures, flatten annotations of other programs or delete annotated pages, and disables those tools with a reason
   where the PDF cannot be rewritten.

A save handler that combines them:

```tsx
const ref = useRef<NinoxDocumentViewerHandle>(null);

async function save() {
  const viewer = ref.current!;
  if (viewer.hasStructuralChanges()) {
    await api.replaceFile(id, await viewer.exportAnnotatedPdf());
  } else {
    await api.saveXfdf(id, viewer.exportXfdf());
  }
  viewer.markSaved();
}

<NinoxDocumentViewer
  ref={ref}
  file={{ bytes, name: "contract.pdf" }}
  xfdf={storedXfdf}
  author={user.name}
  authorId={user.id}
  structuralSave
  onSave={save}
  onDocumentChange={() => setDirty(true)}
/>;
```

- With `onSave`, writable PDFs and images get a Save icon and a "Save" menu item, disabled while nothing is unsaved.
  Ctrl/Cmd+S calls `onSave`; Save as / Export moves to Ctrl/Cmd+Shift+S.
- Text files use `onSaveText(bytes)` the same way. The bytes keep the file's encoding, line endings and byte order
  mark. Without `onSaveText`, non-UTF-8 text files open read-only.
- With `onClose` + `saveOnClose` + `onDiscard`, closing with unsaved changes asks Save / Don't save / Cancel (the user
  can change this in the settings). The host saves in `onClose`, and gets `onDiscard` for Don't save.
- Call `markSaved()` after every save during the session, so the unsaved marker and `isChangedSinceOpen()` are right.

## Host callbacks

### Flatten (`onFlatten`)

Offers "Flatten annotations…" in the main menu for PDFs and images (not read-only). After the user confirms, the
viewer calls `onFlatten(bytes, { keepVersion })` with the document where every annotation is drawn into the pages (a
PDF, or the image in its own format). The host stores the bytes and reloads the document. `keepVersion` is the user's
answer to "Keep the current state as a version"; it is asked only when `versioning.autoVersioning` is `false`, and is
`true` otherwise. Flatten is refused for signed PDFs, PDFs over 50 MB, PDFs not fully readable or with annotations of
other programs, and for image formats or sizes that cannot be re-encoded.

### Protect (`onProtect`)

Offers "Protect document…" for PDFs. The user picks write protection or an own permissions password; the viewer
draws signatures and stamps into the pages, encrypts the PDF with a permissions password and no open password, and
calls `onProtect(bytes)`. The host stores the bytes and reloads.

### Signing line (`signingLine`)

`signingLine={{ mode, userName, userId, label? }}` adds a line `Signed with <label> | <userName> [<userId>] | <UTC
time>` under new handwritten signatures. `"optional"` shows an unchecked "Add signing line" checkbox in the signature
dialog, `"always"` a checked, disabled one. `label` defaults to `NinoxDocumentViewer`. The line is drawn text, not a
cryptographic signature.

### Signature and stamp library on the server

Saved signatures and custom stamps live in the `storage` store under the keys `library:signatures` and
`library:stamps` (whole arrays, validated when read). To keep them per user on your server, pass a `KeyValueStore`
backed by your API and set `libraryOnServer` so the settings say so:

```ts
const serverStore: KeyValueStore = {
  get: (key) => api.get(key),
  set: (key, value) => api.put(key, value),
  remove: (key) => api.del(key),
};
```

Uploaded signature images are scaled to at most 1200 px and refused above 512 KB, so items stay small. Handwritten
signatures are personal data: with a server store the host is responsible for access control (only the user),
retention and deletion ([ADR 0004](../adr/0004-platform-adapters-and-storage.md)).

Workspace stamps (`workspaceStamps={{ canManage }}`) are a shared list under `library:workspace-stamps`. If the store
rejects a write of that key (no permission, offline), the viewer shows an error and reloads the list.

### Versioning host (ADR 0016)

Pass a `VersioningHost` to show the Versions tab:

```ts
const versioning: VersioningHost = {
  canWrite: true, // Create version and Restore
  canDelete: false, // Delete on archived versions
  list: async () => [{ n: 2, current: true, byName: "Ada Example", at: Date.now() }], // current first, then newest
  load: async (n) => ({ name: `v${n}.pdf`, bytes, xfdf: null }), // for Open and Compare
  create: async (comment) => ({ n: 3 }), // save pending edits, then label the current state
  restore: async (n) => {}, // save, archive, restore n, reload
  remove: async (n) => {}, // delete archived version n
  // optional: upload(file, comment), lock(n, { save }), autoVersioning
};
```

- The Versions tab is shown for every file type. Create version is offered for PDFs and images, Compare for PDFs,
  images and text files (side by side, from a viewer width of 1024 px).
- The create, restore and delete dialogs stay open until your promise settles. Save pending edits inside `create` and
  `restore` through the handle, then call `markSaved()`.
- Naming, storage, pruning, permissions and audit stay in the host. Details:
  [ADR 0016](../adr/0016-document-versioning-host-api.md).

### Upload mode (`onPickFile`)

Without `file`, `onPickFile` turns the start page into an upload target: a file the user picks, drops or opens with
Ctrl/Cmd+O goes to the host instead of being opened. Only kinds the viewer can display reach the host (never `.dwg`,
`.xfdf` or unknown files). The viewer shows its loading state until the promise settles, then the start page again;
the host reports errors itself.

### Document information (`documentInfo`)

`documentInfo={async () => ({ name, type, size, version?, createdBy?, createdAt?, modifiedBy?, modifiedAt?, sha256? })}`
fills the "Document information" dialog. Times are milliseconds since the epoch.

## XFDF round trip

XFDF is the XML format for PDF annotations and form values. The viewer reads and writes the dialect described in
[ADR 0005](../adr/0005-xfdf-compatibility.md), and the round trip is exact: importing what `exportXfdf()` returned
gives the same annotations, replies, review status and field values.

- In: the `xfdf` prop (after `file` opens) or `handle.importXfdf(xfdf)`. Check `hostXfdfImported()` to see whether
  the import was clean.
- Out: `handle.exportXfdf()`.
- Users can also import and export XFDF files in the Annotate tab.
- For server-side work the package exports `parseXfdf(xml, pages, fields?)`, which returns
  `{ annotations, formValues, deletedIds, warnings }` and throws `XfdfParseError` on invalid XML, and
  `serializeXfdf(model)`.

## Supported file types

| Kind       | Extensions                                                                                                          | What users can do                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| PDF        | `.pdf` (also encrypted, PDF/A, with attachments and layers)                                                         | View, search, annotate, comment, fill and design forms, sign, page operations, export, print.           |
| Images     | `.png`, `.jpg`, `.jpeg`, `.gif`, `.bmp`, `.webp`; `.heic`, `.heif`, `.avif`, TIFF where the browser decodes them    | Same annotation tools as PDF; export as PDF, PNG or JPEG.                                               |
| Word       | `.docx`                                                                                                             | Read-only. Export as PDF, print, or "Annotate as PDF" to use all PDF tools on a PDF copy.               |
| PowerPoint | `.pptx`                                                                                                             | Read-only, as for Word.                                                                                 |
| Excel      | `.xlsx`                                                                                                             | Read-only, shown as printed pages with a worksheet picker; as for Word.                                 |
| CAD        | `.dxf`                                                                                                              | Read-only with pan, zoom and layers (WebGL); as for Word. `.dwg` is refused with a hint to save as DXF. |
| Text, code | `.txt`, `.md`, `.json`, `.xml`, `.html`, `.yaml`, `.csv`, `.log`, common code files; any other UTF-8 or UTF-16 text | Edit with syntax highlighting; Markdown and HTML preview; save through `onSaveText`.                    |
| XFDF       | `.xfdf`                                                                                                             | Imported into the open PDF.                                                                             |

The start page lists every extension. `.doc`, `.ppt`, `.xls` and `.dwg` are not supported.

## UI languages

`en-US`, `en-GB`, `de-DE`, `es-ES`, `fr-FR`, `it-IT`, `ca-ES`, `pl-PL`, `ru-RU`, `zh-CN`, `zh-TW`.

Order of precedence: the language the user picked in the settings, then the `locale` prop, then the browser
languages, then `en-US`. Tags are matched by region, then by language (`en-AU` → `en-GB`, `es-MX` → `es-ES`, `zh-HK`
→ `zh-TW`). With `languageFixed` only `locale` counts.

`hostLocaleFor(language, navigator.languages)` returns `en-GB` for a host's `en` when a browser language is British
English, and `language` otherwise. Adding a language: see the
[README](../../README.md#adding-a-ui-language) and [ADR 0014](../adr/0014-ui-languages.md).

## Styling and CSS

- Import `@ninox/ninox-document-viewer/style.css` once. All rules are scoped under the root class `.ndv`, so they do
  not style the host page.
- The viewer fills its container: give the container a height (`height: 100%` up a chain of sized parents, or a fixed
  height).
- Brand colours: prefer `titleBarColor`. For further tuning, the design tokens are CSS custom properties on `.ndv`,
  for example `--ndv-brand`, `--ndv-brand-2`, `--ndv-on-brand`, `--ndv-accent`, `--ndv-bg`, `--ndv-surface`,
  `--ndv-text`, `--ndv-border`, `--ndv-radius` and `--ndv-font`. They differ per design and theme
  (`.ndv[data-design="modern"]`, `.ndv[data-theme="dark"]`). They are not a stable API; pin the package version if you
  override them.
- `className` adds a class to the root for your own overrides.
- On phones (window width up to 768 px) the side panels become a drawer and a bottom sheet.

## Storage and platform adapters

`storage` keeps settings (design, theme, language, author name, panel sizes, zoom mode, tool styles), saved signatures
and custom stamps:

- default: IndexedDB database `ninoxdocumentviewer` in the user's browser profile, with an in-memory fallback where
  IndexedDB is not available;
- `"memory"`: nothing survives a reload (kiosk or privacy mode);
- your own `KeyValueStore` (`get`, `set`, `remove`), for example to sync between devices. `createMemoryStore()` and
  `createIndexedDbStore()` are exported.

`platform` replaces the browser services: `saveFile(data, name, mimeType)`, `pickFiles(accept, multiple)`,
`print(job)`, and optionally `printPdf(bytes, name)` (hand PDFs to a native print dialog) and `openUrl(url)` (external
links; default: a new browser tab). `browserPlatform` is the exported default. See
[ADR 0004](../adr/0004-platform-adapters-and-storage.md).

## Thumbnails in Node.js

`renderThumbnail` makes a JPEG thumbnail on a server, without a browser or React: page 1 of a PDF, or an image.

```ts
import { readFile, writeFile } from "node:fs/promises";
import { renderThumbnail } from "@ninox/ninox-document-viewer/thumbnail";

const bytes = new Uint8Array(await readFile("text.pdf"));
const thumbnail = await renderThumbnail(bytes, { maxSize: 1024, quality: 0.8 });
if (thumbnail) await writeFile("thumb.jpg", thumbnail.bytes);
```

- Returns `{ bytes, mimeType: "image/jpeg", width, height }`, or `null` for files without a thumbnail (Office, DXF,
  text, HEIC, CMYK TIFF, DNG, unreadable image headers, PDFs that need a password).
- `maxSize` is the longest side (default 1024, never enlarged), `quality` 0..1 (default 0.8), `maxPixels` the largest
  image decoded (default 100 000 000; larger throws `ThumbnailTooLargeError`).
- Measured with the 0.3.1 build on Node 24.20 (Windows, one run, first call including module load): the 3-page sample
  `samples/documents/text.pdf` gave a 724 × 1024 JPEG of 87 KB in 1.5 s; `encrypted.pdf` and `budget.xlsx` returned
  `null`.
- Needs Node.js 22.23.4 or later and `@napi-rs/canvas`. Rendering runs on the calling thread and a crafted file can keep
  it busy: call it in a worker thread or child process with a timeout when files come from users.

More details: [README, Thumbnails in Node.js](../../README.md#thumbnails-in-nodejs).

## Browser support

- CI runs the end-to-end suite in current desktop Chromium, Firefox and WebKit (Playwright), and the phone layout in
  emulated Pixel 7 (Chromium) and iPhone 14 (WebKit).
- The build uses Vite's default target (Chrome and Edge 111, Firefox 114, Safari 16.4). Older browsers are not tested.
- DXF needs WebGL. HEIC/HEIF and TIFF open only in browsers that decode them (Safari); other browsers show a hint.

## Security notes

- **No network, no cookies.** The viewer loads only its own static assets. Files are parsed on the client. Links in
  documents open in a new tab (or through `platform.openUrl`), never inside the viewer.
- **HTML preview sandbox.** HTML files open in source view. The preview is a sandboxed frame with no `allow-*` token
  and a strict CSP, after a sanitiser pass; scripts, links, forms and remote resources do not work there. Very large
  or complex HTML is not previewed. A host CSP with `style-src 'self'` blocks the preview's inline styles; check your
  CSP. Details and residual risks: [ADR 0017](../adr/0017-html-preview-sandbox.md).
- **Encrypted PDFs.** The user enters the password in the viewer. It is kept in memory for the open document (to
  re-apply the protection on export) and is not written to the `storage` store.
  `canEmbedAnnotations()` is false for encrypted PDFs, so save annotations as XFDF for them. Exports can be protected
  with a password (PDF 1.5 or later).
- **Signatures are not verified.** Digital signature fields are listed with their metadata, but the cryptographic
  signature is not checked; the viewer says so to the user. Handwritten signatures are images, and the optional
  signing line is text. Neither is a qualified electronic signature.
- **`readOnly`, `allowPrint`, `allowSave` are UI controls**, not access control. The browser menu, screenshots and the
  bytes you hand to the viewer remain the host's concern. Enforce permissions on your server.
- **Personal data.** Author names, user ids and handwritten signatures are stored in annotations and in the `storage`
  store. With the default store they stay on the device.
- Report vulnerabilities as described in [SECURITY.md](../../SECURITY.md).

## Limits and known limitations

- Digital signatures are not cryptographically verified.
- DOCX, PPTX, XLSX and DXF are read-only. Their PDF export is page images, not searchable text.
- XLSX shows the values Excel saved (no recalculation); pictures, charts, comments and conditional formatting are not
  shown. Workbooks with more than 500,000 cells to lay out are refused.
- PPTX: no animations, no EMF/WMF pictures, no linked media; embedded fonts are not used in the PDF export.
- DXF: one-pixel lines, no paper space or layouts; WebGL is required. DWG is not supported.
- Flatten is refused for PDFs over 50 MB and for signed PDFs.
- HTML preview: no scripts, links or remote resources; files over 500,000 characters (and other size limits in ADR 0017) are not previewed.
- PDF/A export repairs what the viewer adds, not problems already in the source (for example non-embedded fonts); these
  are reported as warnings.
- Copy and paste of annotations works within one browser tab.

The full list is in the [README](../../README.md#known-limitations).

## Troubleshooting

| Symptom                                                                    | Cause and fix                                                                                                                                              |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The viewer is empty or 0 px high.                                          | The container has no height. Give it one (for example `height: 100vh`).                                                                                    |
| The viewer has no styles.                                                  | Import `@ninox/ninox-document-viewer/style.css`.                                                                                                           |
| Some PDF text is missing or in the wrong font; JPEG 2000 images are blank. | The pdf.js assets are not reachable. Serve `dist/lib/pdfjs/` and pass its URL as `pdfjsAssetsUrl` (with a trailing slash). Check the network tab for 404s. |
| "Worker" errors in the console, PDFs never finish loading.                 | `dist/lib/assets/` is not served next to `ninoxdocumentviewer.js` (check the network tab for a 404 on `pdf.worker…mjs`).                                   |
| A file opens as text or is "not supported".                                | The `name` has the wrong extension. DOCX, PPTX, XLSX and XFDF are recognised by their extension only.                                                      |
| Page tools, attachments and form design are disabled.                      | A host `file` keeps them off unless you pass `structuralSave` and save `exportAnnotatedPdf()` when `hasStructuralChanges()` is true.                       |
| The language is not the one in `locale`.                                   | The user picked another language in the settings. Pass `languageFixed` to force `locale`.                                                                  |
| "Clear all comments" leaves comments the user wrote earlier.               | Own comments are matched by `authorId` (by name only where an id is missing). Pass the same `authorId` in every session.                                   |
| Saved signatures are gone in another browser.                              | The default store is per browser profile. Pass a server-backed `storage`.                                                                                  |
| The HTML preview is unstyled.                                              | Your page's CSP blocks inline styles in the preview frame (see Security notes).                                                                            |
| `renderThumbnail` returns `null`.                                          | The file kind has no thumbnail, or the PDF needs a password.                                                                                               |
