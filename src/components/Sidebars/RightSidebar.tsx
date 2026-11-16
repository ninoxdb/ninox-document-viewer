import { History, MessageSquare, SlidersHorizontal, TextCursorInput, X } from "lucide-react";
import type { MessageKey } from "../../lib/i18n";
import type { RightTab } from "../../lib/storage/settings";
import { useViewer, useViewerState } from "../context";
import { IconButton } from "../ui/ui";
import { CommentsPanel } from "./CommentsPanel";
import { FormPanel } from "./FormPanel";
import { ResizeHandle } from "./ResizeHandle";
import { sidebarWidthStyle, useSidebarWidth } from "./sidebarWidth";
import { StylePanel } from "./StylePanel";
import { VersionsPanel } from "./VersionsPanel";

const TABS: Array<{ id: RightTab; label: MessageKey; icon: React.ReactNode }> = [
  { id: "style", label: "style", icon: <SlidersHorizontal size={18} /> },
  { id: "comments", label: "comments", icon: <MessageSquare size={18} /> },
  { id: "form", label: "form", icon: <TextCursorInput size={18} /> },
  { id: "versions", label: "versions", icon: <History size={18} /> },
];

/** Right panel with properties, comments and form field settings. */
export function RightSidebar() {
  const { store, t, versioning } = useViewer();
  const { open, tab: chosen } = useViewerState((s) => s.settings.rightSidebar);
  const isMobile = useViewerState((s) => s.isMobile);
  const docMode = useViewerState((s) => s.mode === "pdf" || s.mode === "image");
  const { width } = useSidebarWidth("right");
  if (!open) return null;
  // Versions only with a host that supports them (V5), and only Versions outside pdf/image mode
  // (EF17); a remembered tab falls back otherwise.
  const tabs = !docMode
    ? TABS.filter((item) => item.id === "versions")
    : versioning
      ? TABS
      : TABS.filter((item) => item.id !== "versions");
  const tab = tabs.some((item) => item.id === chosen) ? chosen : tabs[0].id;
  return (
    <aside
      className="nxdv-right"
      style={sidebarWidthStyle("right", width)}
      aria-label={t(tabs.find((x) => x.id === tab)!.label)}
    >
      {!isMobile && <ResizeHandle side="right" />}
      <div className="nxdv-right-header">
        <div className="nxdv-pill-tabs" role="tablist">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-label={t(item.label)}
              data-tooltip={t(item.label)}
              onClick={() => store.getState().openRightTab(item.id)}
            >
              {item.icon}
            </button>
          ))}
        </div>
        <IconButton
          label={t("close")}
          icon={<X size={18} />}
          onClick={() => store.getState().setRightSidebar({ open: false })}
        />
      </div>
      <div className="nxdv-panel-scroll" role="tabpanel">
        {tab === "style" && <StylePanel />}
        {tab === "comments" && <CommentsPanel />}
        {tab === "form" && <FormPanel />}
        {tab === "versions" && <VersionsPanel />}
      </div>
    </aside>
  );
}
