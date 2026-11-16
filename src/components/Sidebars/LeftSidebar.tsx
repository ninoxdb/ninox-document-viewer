import {
  Bookmark,
  ChevronRight,
  Download,
  ExternalLink,
  FileSignature,
  Layers,
  LayoutGrid,
  ListTree,
  Paperclip,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import type { MessageKey } from "../../lib/i18n";
import { removeAttachment, removeBookmark, renameBookmark } from "../../lib/model/mutations";
import type { LeftTab } from "../../lib/storage/settings";
import { selectDoc, type OutlineNode } from "../../state/store";
import { formatSize } from "../../lib/format";
import { useStructuralBlockReason, useViewer, useViewerState } from "../context";
import { IconButton } from "../ui/ui";
import { LayersPanel } from "./LayersPanel";
import { PagesPanel } from "./PagesPanel";
import { ResizeHandle } from "./ResizeHandle";
import { sidebarWidthStyle, useSidebarWidth } from "./sidebarWidth";

const TABS: Array<{ id: LeftTab; label: MessageKey; icon: React.ReactNode }> = [
  { id: "pages", label: "pages", icon: <LayoutGrid size={20} /> },
  { id: "outline", label: "outline", icon: <ListTree size={20} /> },
  { id: "layers", label: "layers", icon: <Layers size={20} /> },
  { id: "bookmarks", label: "bookmarks", icon: <Bookmark size={20} /> },
  { id: "attachments", label: "attachments", icon: <Paperclip size={20} /> },
  { id: "signatures", label: "signatures", icon: <FileSignature size={20} /> },
];

/** Hook returning a function that jumps to a source page index of the main document. */
function useGoToSourcePage() {
  const { controller, store } = useViewer();
  return (sourceIndex: number) => {
    const doc = selectDoc(store.getState());
    const target =
      doc?.pages.findIndex((p) => p.source.kind === "pdf" && p.source.index === sourceIndex) ?? -1;
    if (target >= 0) controller.goToPage(target, "smooth");
    if (store.getState().isMobile) store.getState().setLeftSidebar({ open: false });
  };
}

function OutlineTree({ nodes, depth }: { nodes: OutlineNode[]; depth: number }) {
  const { t } = useViewer();
  const goTo = useGoToSourcePage();
  const [open, setOpen] = useState<Set<number>>(
    () => new Set(depth === 0 ? nodes.map((_, i) => i) : []),
  );
  return (
    <ul className="nxdv-tree" role={depth === 0 ? "tree" : "group"}>
      {nodes.map((node, i) => (
        <li
          key={i}
          role="treeitem"
          aria-expanded={node.children.length > 0 ? open.has(i) : undefined}
        >
          <div className="nxdv-tree-row" style={{ paddingInlineStart: depth * 14 }}>
            {node.children.length > 0 ? (
              <button
                type="button"
                className="nxdv-tree-toggle"
                aria-label={node.title}
                data-tooltip={open.has(i) ? t("collapse") : t("expand")}
                data-open={open.has(i) || undefined}
                onClick={() => {
                  const next = new Set(open);
                  if (next.has(i)) next.delete(i);
                  else next.add(i);
                  setOpen(next);
                }}
              >
                <ChevronRight size={14} />
              </button>
            ) : (
              <span className="nxdv-tree-spacer" />
            )}
            {node.url ? (
              <a
                href={node.url}
                target="_blank"
                rel="noopener noreferrer"
                className="nxdv-tree-label"
              >
                {node.title} <ExternalLink size={12} />
              </a>
            ) : (
              <button
                type="button"
                className="nxdv-tree-label"
                style={{
                  fontWeight: node.bold ? 600 : undefined,
                  fontStyle: node.italic ? "italic" : undefined,
                }}
                onClick={() => node.pageIndex !== null && goTo(node.pageIndex)}
              >
                {node.title}
              </button>
            )}
          </div>
          {node.children.length > 0 && open.has(i) && (
            <OutlineTree nodes={node.children} depth={depth + 1} />
          )}
        </li>
      ))}
    </ul>
  );
}

function OutlinePanel() {
  const { t } = useViewer();
  const outline = useViewerState((s) => s.outline);
  return outline.length > 0 ? (
    <OutlineTree nodes={outline} depth={0} />
  ) : (
    <p className="nxdv-empty">{t("noOutline")}</p>
  );
}

function BookmarksPanel() {
  const { store, controller, t } = useViewer();
  const doc = useViewerState(selectDoc);
  const [editing, setEditing] = useState<string | null>(null);
  if (!doc) return null;
  const items = doc.bookmarks
    .map((b) => ({ ...b, index: doc.pages.findIndex((p) => p.id === b.pageId) }))
    .filter((b) => b.index >= 0)
    .sort((a, b) => a.index - b.index);
  if (items.length === 0) return <p className="nxdv-empty">{t("noBookmarks")}</p>;
  return (
    <ul className="nxdv-list">
      {items.map((b) => (
        <li key={b.id} className="nxdv-list-item">
          <Bookmark size={16} aria-hidden="true" />
          {editing === b.id ? (
            <input
              autoFocus
              aria-label={t("rename")}
              defaultValue={b.title}
              onBlur={(e) => {
                store.getState().commit((d) => renameBookmark(d, b.id, e.target.value || b.title));
                setEditing(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setEditing(null);
                e.stopPropagation();
              }}
            />
          ) : (
            <button
              type="button"
              className="nxdv-list-label"
              onClick={() => controller.goToPage(b.index, "smooth")}
            >
              {b.title}
              <small>{t("goToPage", { page: b.index + 1 })}</small>
            </button>
          )}
          <IconButton
            label={t("rename")}
            icon={<Pencil size={14} />}
            onClick={() => setEditing(b.id)}
          />
          <IconButton
            label={t("removeBookmark")}
            icon={<Trash2 size={14} />}
            onClick={() => store.getState().commit((d) => removeBookmark(d, b.id))}
          />
        </li>
      ))}
    </ul>
  );
}

function AttachmentsPanel() {
  const { store, controller, runtime, t, readOnly, allowSave } = useViewer();
  const blocked = useStructuralBlockReason();
  const embedded = useViewerState((s) => s.embeddedFiles);
  const added = useViewerState((s) => selectDoc(s)?.attachments) ?? [];
  return (
    <div>
      {!readOnly && (
        <div className="nxdv-panel-toolbar">
          <IconButton
            disabledReason={blocked}
            label={t("attachFile")}
            text={t("attachFile")}
            icon={<Plus size={16} />}
            onClick={() => void controller.attachFiles()}
          />
        </div>
      )}
      {embedded.length === 0 && added.length === 0 && (
        <p className="nxdv-empty">{t("noAttachments")}</p>
      )}
      <ul className="nxdv-list">
        {embedded.map((f) => (
          <li key={f.key} className="nxdv-list-item">
            <Paperclip size={16} aria-hidden="true" />
            <span className="nxdv-list-label">
              {f.name}
              <small>
                {formatSize(f.size)} · {t("embedded")}
                {f.description ? ` · ${f.description}` : ""}
              </small>
            </span>
            {allowSave && (
              <IconButton
                label={`${t("download")} ${f.name}`}
                icon={<Download size={14} />}
                onClick={() => void controller.downloadEmbedded(f.key)}
              />
            )}
          </li>
        ))}
        {added.map((a) => (
          <li key={a.id} className="nxdv-list-item">
            <Paperclip size={16} aria-hidden="true" />
            <span className="nxdv-list-label">
              {a.name}
              <small>
                {formatSize(runtime.sources.get(a.sourceKey)?.bytes.byteLength ?? 0)} ·{" "}
                {t("addedByYou")}
              </small>
            </span>
            {allowSave && (
              <IconButton
                label={`${t("download")} ${a.name}`}
                icon={<Download size={14} />}
                onClick={() => void controller.downloadEmbedded(a.sourceKey)}
              />
            )}
            <IconButton
              label={t("delete")}
              icon={<Trash2 size={14} />}
              onClick={() => store.getState().commit((d) => removeAttachment(d, a.id))}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function SignaturesPanel() {
  const { store, controller, t, locale } = useViewer();
  const fields = useViewerState((s) => s.signatureFields);
  const doc = useViewerState(selectDoc);
  const goTo = useGoToSourcePage();
  const placed = (doc?.annotations ?? []).filter((a) => a.type === "stamp" && a.isSignature);
  if (fields.length === 0 && placed.length === 0)
    return <p className="nxdv-empty">{t("noSignatures")}</p>;
  return (
    <div>
      {fields.length > 0 && (
        <>
          <h3 className="nxdv-panel-heading">{t("digitalSignature")}</h3>
          <ul className="nxdv-list">
            {fields.map((f) => (
              <li
                key={f.fieldName}
                className="nxdv-list-item nxdv-signature-item"
                data-signed={f.signed || undefined}
              >
                <FileSignature size={16} aria-hidden="true" />
                <button
                  type="button"
                  className="nxdv-list-label"
                  onClick={() => f.pageIndex >= 0 && goTo(f.pageIndex)}
                >
                  {f.signed ? t("signedBy", { name: f.signerName || "—" }) : t("unsignedField")}
                  <small>
                    {f.fieldName}
                    {f.date ? ` · ${new Date(f.date).toLocaleString(locale)}` : ""}
                    {f.reason ? ` · ${f.reason}` : ""}
                    {f.location ? ` · ${f.location}` : ""}
                  </small>
                </button>
              </li>
            ))}
          </ul>
          {fields.some((f) => f.signed) && (
            <p className="nxdv-note">
              <ShieldAlert size={14} aria-hidden="true" /> {t("signatureNotVerified")}
            </p>
          )}
        </>
      )}
      {placed.length > 0 && (
        <>
          <h3 className="nxdv-panel-heading">{t("placedSignatures")}</h3>
          <ul className="nxdv-list">
            {placed.map((a) => {
              const index = doc?.pages.findIndex((p) => p.id === a.pageId) ?? -1;
              return (
                <li key={a.id} className="nxdv-list-item">
                  <FileSignature size={16} aria-hidden="true" />
                  <button
                    type="button"
                    className="nxdv-list-label"
                    onClick={() => {
                      controller.goToPage(index, "smooth");
                      store.getState().select({ kind: "annotation", ids: [a.id] });
                    }}
                  >
                    {a.author}
                    <small>
                      {t("goToPage", { page: index + 1 })} ·{" "}
                      {new Date(a.createdAt).toLocaleString(locale)}
                    </small>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** Left panel: icon rail (or tab row) plus the active panel. */
export function LeftSidebar() {
  const { store, t } = useViewer();
  const { open, tab: chosenTab, expanded } = useViewerState((s) => s.settings.leftSidebar);
  const hasLayers = useViewerState((s) => s.layers.length > 0);
  const isMobile = useViewerState((s) => s.isMobile);
  const { width } = useSidebarWidth("left");
  // The layers tab only exists for PDFs with layers; a remembered choice falls back to pages.
  const tabs = hasLayers ? TABS : TABS.filter((x) => x.id !== "layers");
  const tab = tabs.some((x) => x.id === chosenTab) ? chosenTab : "pages";
  const select = (id: LeftTab) => {
    const s = store.getState();
    if (open && tab === id) s.setLeftSidebar({ open: false });
    else s.openLeftTab(id);
  };
  const grid = open && expanded && tab === "pages";
  return (
    <aside
      className="nxdv-left"
      style={sidebarWidthStyle("left", width)}
      data-open={open || undefined}
      data-expanded={grid || undefined}
      aria-label={t("pages")}
    >
      <nav className="nxdv-rail" role="tablist" aria-orientation="vertical">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            className="nxdv-rail-tab"
            aria-selected={open && tab === item.id}
            aria-label={t(item.label)}
            data-tooltip={t(item.label)}
            onClick={() => select(item.id)}
          >
            {item.icon}
          </button>
        ))}
      </nav>
      {open && (
        <div
          className="nxdv-left-panel"
          role="tabpanel"
          aria-label={t(TABS.find((x) => x.id === tab)!.label)}
        >
          <h2 className="nxdv-panel-title">{t(TABS.find((x) => x.id === tab)!.label)}</h2>
          <div className="nxdv-panel-scroll">
            {tab === "pages" && <PagesPanel />}
            {tab === "outline" && <OutlinePanel />}
            {tab === "layers" && <LayersPanel />}
            {tab === "bookmarks" && <BookmarksPanel />}
            {tab === "attachments" && <AttachmentsPanel />}
            {tab === "signatures" && <SignaturesPanel />}
          </div>
        </div>
      )}
      {/* The expanded pages grid has its own width (U2). */}
      {open && !grid && !isMobile && <ResizeHandle side="left" />}
    </aside>
  );
}
