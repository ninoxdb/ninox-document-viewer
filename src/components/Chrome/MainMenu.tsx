import {
  Download,
  Save,
  FileDown,
  FolderOpen,
  History,
  Info,
  Layers,
  Maximize,
  Menu,
  Minimize,
  PanelRight,
  Printer,
  Settings,
  Shield,
  SquareArrowOutUpRight,
  X,
  CircleX,
} from "lucide-react";
import { selectDirty } from "../../state/store";
import { useFlattenBlockReason, usePrintBlockReason, useViewer, useViewerState } from "../context";
import { IconButton, MenuButton, type MenuItem } from "../ui/ui";
import { canPrint, hostSave, printDocument, saveDocument } from "./documentActions";

/** Burger menu with the title bar's document actions, shown when the host hides the title bar. */
export function MainMenu({ className }: { className?: string }) {
  const viewer = useViewer();
  const { store, controller, t, allowSave, hostFile, onDownloadOriginal, versioning } = viewer;
  const { onFlatten, onProtect, readOnly, onDiscard, canDiscard } = viewer;
  // Re-evaluated on every store change, so edits enable it while the menu is shown (CL3).
  const discardable = useViewerState(() => canDiscard());
  const hasMode = useViewerState((s) => s.mode !== null);
  const printable = useViewerState((s) => s.allowPrint && canPrint(s.mode, controller.platform));
  const flattenable = useViewerState((s) => s.mode === "pdf" || s.mode === "image");
  // Text files change too once the host stores them, so they get manual versions (LT17).
  const versionable = useViewerState(
    (s) => s.mode === "pdf" || s.mode === "image" || s.mode === "text",
  );
  const saveShown = useViewerState((s) => hostSave(s, viewer) !== undefined);
  const dirty = useViewerState(selectDirty);
  const flattenBlocked = useFlattenBlockReason();
  const printBlocked = usePrintBlockReason();
  const protectBlocked = useFlattenBlockReason(true);
  const isPdf = useViewerState((s) => s.mode === "pdf");

  const items: MenuItem[] = [
    ...(hostFile
      ? []
      : [
          {
            label: t("openFile"),
            icon: <FolderOpen size={18} />,
            shortcut: "Ctrl+O",
            onSelect: () => void controller.pickAndOpen(),
          },
        ]),
    ...(saveShown
      ? [
          {
            label: t("save"),
            icon: <Save size={18} />,
            shortcut: "Ctrl+S",
            disabledReason: dirty ? undefined : t("noUnsavedChanges"),
            onSelect: () => hostSave(store.getState(), viewer)?.(),
          },
        ]
      : []),
    ...(hasMode && allowSave
      ? [
          {
            label: t("saveAs"),
            icon: <Download size={18} />,
            shortcut: saveShown ? "Ctrl+Shift+S" : "Ctrl+S",
            onSelect: () => saveDocument(viewer),
          },
        ]
      : []),
    ...(printable
      ? [
          {
            label: t("print"),
            icon: <Printer size={18} />,
            // Ctrl+P does not print then, so it is not offered.
            shortcut: printBlocked ? undefined : "Ctrl+P",
            disabledReason: printBlocked,
            onSelect: () => printDocument(viewer),
          },
        ]
      : []),
    ...(versionable && versioning?.canWrite
      ? [
          {
            label: t("createVersion"),
            icon: <History size={18} />,
            onSelect: () => store.getState().openDialog("createVersion"),
          },
        ]
      : []),
    ...(flattenable && onFlatten && !readOnly
      ? [
          {
            label: t("flattenMenu"),
            icon: <Layers size={18} />,
            disabledReason: flattenBlocked,
            onSelect: () => store.getState().openDialog("flatten"),
          },
        ]
      : []),
    ...(isPdf && onProtect && !readOnly
      ? [
          {
            label: t("protectMenu"),
            icon: <Shield size={18} />,
            disabledReason: protectBlocked,
            onSelect: () => store.getState().openDialog("protect"),
          },
        ]
      : []),
    ...(onDownloadOriginal
      ? [
          {
            label: t("downloadOriginal"),
            icon: <FileDown size={18} />,
            onSelect: onDownloadOriginal,
          },
        ]
      : []),
    {
      label: t("settings"),
      icon: <Settings size={18} />,
      separated: true,
      onSelect: () => store.getState().openDialog("settings"),
    },
    ...(onDiscard
      ? [
          {
            label: t("closeWithoutSaving"),
            icon: <CircleX size={18} />,
            disabledReason: discardable ? undefined : t("noUnsavedChanges"),
            onSelect: () => store.getState().openDialog("discard"),
          },
        ]
      : []),
  ];

  return (
    <MenuButton
      className={className}
      label={t("mainMenu")}
      icon={<Menu size={20} />}
      items={items}
    />
  );
}

/** Save icon (SO1): runs the host Save, disabled while nothing is unsaved; nothing without one. */
export function SaveButton() {
  const viewer = useViewer();
  const shown = useViewerState((s) => hostSave(s, viewer) !== undefined);
  const dirty = useViewerState(selectDirty);
  return shown ? (
    <IconButton
      label={viewer.t("save")}
      shortcut="Ctrl+S"
      icon={<Save size={20} />}
      disabledReason={dirty ? undefined : viewer.t("noUnsavedChanges")}
      onClick={() => hostSave(viewer.store.getState(), viewer)?.()}
    />
  ) : null;
}

/** The host's close button (`onClose` prop); nothing when the host has none. */
export function CloseButton() {
  const { onClose, t } = useViewer();
  return onClose ? (
    <IconButton label={t("close")} icon={<X size={20} />} onClick={() => onClose()} />
  ) : null;
}

/** Toggles the right panel, which shows the Versions tab in Office, DXF and text mode (EF17). */
export function VersionsButton() {
  const { store, versioning, t } = useViewer();
  const open = useViewerState((s) => s.settings.rightSidebar.open);
  return versioning ? (
    <IconButton
      label={t("toggleRightSidebar")}
      icon={<PanelRight size={20} />}
      pressed={open}
      onClick={() => store.getState().setRightSidebar({ open: !open })}
    />
  ) : null;
}

/**
 * Opens the document information (spec V16), shown when the host passes `documentInfo` and for
 * every PDF (sign-record FI1).
 */
export function InfoButton() {
  const { documentInfo, store, t } = useViewer();
  const isPdf = useViewerState((s) => s.mode === "pdf");
  return documentInfo || isPdf ? (
    <IconButton
      label={t("documentInfo")}
      icon={<Info size={20} />}
      onClick={() => store.getState().openDialog("documentInfo")}
    />
  ) : null;
}

/**
 * Full-screen toggle, shown when the host or the browser supports full screen, preceded by the
 * host's `openAction` icon (SO3).
 */
export function FullscreenButton() {
  const { fullscreen, toggleFullscreen, openAction, t } = useViewer();
  return (
    <>
      {openAction && (
        <IconButton
          label={openAction.label}
          icon={<SquareArrowOutUpRight size={20} />}
          onClick={openAction.onSelect}
        />
      )}
      {toggleFullscreen && (
        <IconButton
          label={fullscreen ? t("exitFullscreen") : t("fullscreen")}
          icon={fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
          onClick={toggleFullscreen}
        />
      )}
    </>
  );
}
