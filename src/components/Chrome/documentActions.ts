import type { PlatformAdapter } from "../../lib/platform/types";
import { isReadOnlyMode, type ViewerMode, type ViewerState } from "../../state/store";
import type { ViewerContextValue } from "../context";

type Viewer = Pick<ViewerContextValue, "store" | "runtime">;

/** Ctrl/Cmd+F, S, P and O: app-level commands that also work while typing in a text field. */
export function isAppShortcut(e: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "key">): boolean {
  return (e.ctrlKey || e.metaKey) && ["f", "s", "p", "o"].includes(e.key.toLowerCase());
}

/**
 * The host Save the viewer shows (SO1/SO2): Ctrl+S, the Save icon and the menu item run it.
 * Text files save through `onSaveText` (LT13); PDFs and images through `onSave` once the host's
 * XFDF imported cleanly. Undefined when none is shown, so Ctrl+S opens Export.
 *
 * @param s - The viewer state.
 * @param viewer - Runtime and the host's save props.
 * @returns The save action, or undefined. It resolves to whether the save succeeded.
 */
export function hostSave(
  s: ViewerState,
  { runtime, onSave, onSaveText }: Pick<ViewerContextValue, "runtime" | "onSave" | "onSaveText">,
): (() => Promise<boolean>) | undefined {
  if (s.readOnly) return undefined;
  // Same condition as the text view's editor (LT12); the file is decoded before the mode switches.
  if (s.mode === "text")
    return onSaveText && runtime.textFile?.encoding === "utf-8"
      ? async () => (await runtime.textActions?.saveToHost?.()) ?? false
      : undefined;
  if (!onSave || (s.mode !== "pdf" && s.mode !== "image") || s.hostXfdfClean !== true)
    return undefined;
  // The host reports failures itself (FileViewer's failed-save dialog).
  return async () => {
    try {
      await onSave();
      return true;
    } catch (error) {
      console.error("NinoxDocumentViewer: save failed", error);
      return false;
    }
  };
}

/**
 * Saves or exports the open document the way its kind needs: read-only formats export a PDF,
 * text files are saved as text, PDFs and images open the export dialog.
 *
 * @param viewer - Store and runtime of the viewer instance.
 * @returns For text files, whether the save succeeded; undefined when a dialog or export took over.
 */
export function saveDocument({ store, runtime }: Viewer): Promise<boolean> | undefined {
  const mode = store.getState().mode;
  if (!mode) return;
  if (mode === "text") return runtime.textActions?.save();
  if (isReadOnlyMode(mode)) runtime.officeActions?.exportPdf();
  else store.getState().openDialog("export");
}

/**
 * Print is offered: a document is open, and text files print through the browser, which hosts
 * printing via `printPdf` (the mobile apps) cannot do.
 *
 * @param mode - The open document's mode.
 * @param platform - The viewer's platform adapter.
 */
export function canPrint(mode: ViewerMode | null, platform: PlatformAdapter): boolean {
  return mode !== null && !(mode === "text" && platform.printPdf);
}

/**
 * Prints the open document: read-only formats and text files print directly, PDFs and images
 * open the print dialog. A PDF that does not allow printing shows why instead (PR1).
 *
 * @param viewer - Store, runtime, controller and translations of the viewer instance.
 */
export function printDocument({
  store,
  runtime,
  controller,
  t,
}: Viewer & Pick<ViewerContextValue, "controller" | "t">): void {
  const mode = store.getState().mode;
  if (!mode || !canPrint(mode, controller.platform)) return;
  if (controller.printDenied()) {
    store.getState().toast(t("printDenied"), "error");
    return;
  }
  if (isReadOnlyMode(mode)) runtime.officeActions?.print();
  else if (mode === "text") runtime.textActions?.print();
  else store.getState().openDialog("print");
}
