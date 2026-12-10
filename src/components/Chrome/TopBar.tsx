import {
  Download,
  FileDown,
  FileText,
  FolderOpen,
  PanelLeft,
  PanelRight,
  Printer,
  Search,
  Settings,
} from "lucide-react";
import { selectDirty } from "../../state/store";
import { usePrintBlockReason, useViewer, useViewerState } from "../context";
import { IconButton } from "../ui/ui";
import { canPrint, hostSave, printDocument, saveDocument } from "./documentActions";
import { CloseButton, FullscreenButton, InfoButton, SaveButton } from "./MainMenu";

/** Neutral document mark. */
function Logo() {
  return <FileText className="nxdv-logo" aria-hidden="true" />;
}

/** Title bar with file name and document-level actions. */
export function TopBar() {
  const viewer = useViewer();
  const { store, controller, t, allowSave, hostFile, onDownloadOriginal, versioning, appName } =
    viewer;
  const fileName = useViewerState((s) => s.fileName);
  const dirty = useViewerState(selectDirty);
  const mode = useViewerState((s) => s.mode);
  const allowPrint = useViewerState((s) => s.allowPrint);
  const printBlocked = usePrintBlockReason();
  const leftOpen = useViewerState((s) => s.settings.leftSidebar.open);
  const rightOpen = useViewerState((s) => s.settings.rightSidebar.open);
  const searchOpen = useViewerState((s) => s.search.open);
  // With a host Save on Ctrl+S, this button is Save as / Export on Ctrl+Shift+S (SO1).
  const saveShown = useViewerState((s) => hostSave(s, viewer) !== undefined);
  const hasDoc = mode === "pdf" || mode === "image";
  const state = store.getState;

  return (
    <header className="nxdv-topbar">
      <div className="nxdv-topbar-start">
        {hasDoc && (
          <IconButton
            label={t("toggleLeftSidebar")}
            icon={<PanelLeft size={20} />}
            pressed={leftOpen}
            onClick={() => state().setLeftSidebar({ open: !leftOpen })}
          />
        )}
        <SaveButton />
        <Logo />
        <div className="nxdv-title">
          <span className="nxdv-app-name">{appName ?? t("appName")}</span>
          {fileName && (
            <span className="nxdv-file-name" data-tooltip={fileName} data-tooltip-overflow>
              {fileName}
              {dirty && (
                <span
                  className="nxdv-dirty"
                  role="img"
                  aria-label={t("unsaved")}
                  data-tooltip={t("unsaved")}
                />
              )}
            </span>
          )}
        </div>
      </div>
      <div className="nxdv-topbar-end">
        {hasDoc && (
          <IconButton
            label={t("search")}
            shortcut="Ctrl+F"
            icon={<Search size={20} />}
            pressed={searchOpen}
            onClick={() => state().setSearch({ open: !searchOpen })}
          />
        )}
        {!hostFile && (
          <IconButton
            label={t("openFile")}
            shortcut="Ctrl+O"
            icon={<FolderOpen size={20} />}
            onClick={() => void controller.pickAndOpen()}
          />
        )}
        {onDownloadOriginal && (
          <IconButton
            label={t("downloadOriginal")}
            icon={<FileDown size={20} />}
            onClick={onDownloadOriginal}
          />
        )}
        {allowPrint && canPrint(mode, controller.platform) && (
          <IconButton
            label={t("print")}
            shortcut="Ctrl+P"
            icon={<Printer size={20} />}
            disabledReason={printBlocked}
            onClick={() => printDocument(viewer)}
          />
        )}
        <IconButton
          label={t("settings")}
          icon={<Settings size={20} />}
          onClick={() => state().openDialog("settings")}
        />
        {mode !== null && allowSave && (
          <IconButton
            className="nxdv-btn-primary"
            label={t("saveAs")}
            shortcut={saveShown ? "Ctrl+Shift+S" : "Ctrl+S"}
            text={saveShown ? t("saveAs") : t("save")}
            icon={<Download size={18} />}
            onClick={() => saveDocument(viewer)}
          />
        )}
        {(hasDoc || (versioning && mode !== null)) && (
          <IconButton
            label={t("toggleRightSidebar")}
            icon={<PanelRight size={20} />}
            pressed={rightOpen}
            onClick={() => state().setRightSidebar({ open: !rightOpen })}
          />
        )}
        <InfoButton />
        <FullscreenButton />
        <CloseButton />
      </div>
    </header>
  );
}
