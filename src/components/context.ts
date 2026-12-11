import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { ViewerController } from "../state/controller.browser";
import type { ViewerRuntime } from "../state/runtime.browser";
import { selectDoc, type ViewerActions, type ViewerState, type ViewerStore } from "../state/store";
import type { PageRef } from "../lib/model/types";
import type { Locale, MessageKey, Translate } from "../lib/i18n";
import { structuralBlock, type StructuralBlock } from "../state/structural";
import { MAX_PIXELS } from "../lib/pdf/rasterize.browser";
import type {
  DocumentInfo,
  NinoxDocumentViewerProps,
  VersioningHost,
} from "./NinoxDocumentViewer/NinoxDocumentViewer";

/** Everything a component of one viewer instance needs. */
export interface ViewerContextValue {
  store: ViewerStore;
  runtime: ViewerRuntime;
  controller: ViewerController;
  t: Translate;
  /** UI language; also the locale for dates and numbers. */
  locale: Locale;
  /** The viewer shows its own title bar; otherwise its actions move to the main menu. */
  titleBar: boolean;
  /** Host prop `appName`: replaces the product name in the title bar; absent means the translated default. */
  appName: string | undefined;
  /** Host prop: no editing UI. */
  readOnly: boolean;
  /** Host prop: save, export and download actions are offered. */
  allowSave: boolean;
  /** The host passed the document (`file` prop), so the user cannot open another one. */
  hostFile: boolean;
  /** Upload mode: the host handles picked files (`onPickFile` without `file`). */
  hostPicks: boolean;
  /** The host sets the author name (`author` prop); the setting cannot be edited. */
  authorLocked: boolean;
  /** The host forces the design / theme (`design`, `theme` props); the settings hide that choice. */
  designForced: boolean;
  themeForced: boolean;
  /** Host prop: signatures and stamps are stored in the workspace, not in this browser. */
  libraryOnServer: boolean;
  /** Host prop `users`: people who can be mentioned with `@`. */
  users: { id: string; name: string }[];
  /** The viewer is in full screen (see {@link toggleFullscreen}). */
  fullscreen: boolean;
  /** Switches full screen; undefined when neither the host nor the browser supports it. */
  toggleFullscreen?: () => void;
  /**
   * Host prop: shows a close button. Leaves browser full screen before calling the host; asks
   * Save / Don't save / Cancel first when unsaved changes would be saved (CL2).
   */
  onClose?: () => void;
  /** The host's `onClose` without asking (the close dialog's Save). */
  closeAndSave?: () => void;
  /** Host props `saveOnClose` + `onDiscard`: closes without saving (CL2 Don't save, CL3). */
  onDiscard?: () => void;
  /** Whether the session is writable and has unsaved changes the host would save on close. */
  canDiscard: () => boolean;
  /** Host prop: the host saves on close; shows the setting "When closing with unsaved changes". */
  saveOnClose: boolean;
  /** Host prop: the host sets the language; the settings hide the language field. */
  languageFixed: boolean;
  /** Host prop: adds a "Download original" action. */
  onDownloadOriginal?: () => void;
  /** Host prop: document versioning (spec V4–V8); absent hides it. */
  versioning?: VersioningHost;
  /** Host prop: stores edited text in the host (LT13); absent keeps "Save" a download. */
  onSaveText?: (bytes: Uint8Array) => Promise<void>;
  /** Host prop: saves pending changes without closing (SO1); absent hides the Save icon for PDFs and images. */
  onSave?: () => Promise<void>;
  /** Host prop: an icon before Full screen (SO3), e.g. "Open in full viewer". */
  openAction?: NinoxDocumentViewerProps["openAction"];
  /** Host prop: stores the flattened document (EF11); absent hides "Flatten annotations…". */
  onFlatten?: NinoxDocumentViewerProps["onFlatten"];
  /** Host prop: source of the document information (V16); absent shows the viewer's own facts for PDFs. */
  documentInfo?: () => Promise<DocumentInfo>;
  /** Host prop: offers the signing line in the signature dialog (sign-record SL1). */
  signingLine?: NinoxDocumentViewerProps["signingLine"];
  /** Host prop: stores the protected PDF; absent hides "Protect document…" (P1). */
  onProtect?: NinoxDocumentViewerProps["onProtect"];
}

export const ViewerContext = createContext<ViewerContextValue | null>(null);

/**
 * Accesses the surrounding viewer instance.
 *
 * @returns Store, runtime, controller and translations.
 * @throws When used outside `<NinoxDocumentViewer>`.
 */
export function useViewer(): ViewerContextValue {
  const value = useContext(ViewerContext);
  if (!value) throw new Error("useViewer must be used inside <NinoxDocumentViewer>");
  return value;
}

/**
 * Subscribes to a slice of the viewer state.
 *
 * @param selector - Picks the needed value; re-renders when it changes (Object.is).
 * @returns The selected value.
 */
export function useViewerState<T>(selector: (state: ViewerState & ViewerActions) => T): T {
  return useStore(useViewer().store, selector);
}

/**
 * Like {@link useViewerState}, but compares arrays and objects shallowly, so
 * selectors may build new arrays (e.g. filter by page) without re-rendering
 * when the items are unchanged.
 *
 * @param selector - Picks the needed values.
 * @returns The selected value.
 */
export function useViewerStateShallow<T>(selector: (state: ViewerState & ViewerActions) => T): T {
  return useStore(useViewer().store, useShallow(selector));
}

/**
 * Subscribes to the layer visibility the user changed for a page's PDF source.
 *
 * @param page - The page.
 * @returns Visibility by pdf.js group id, or undefined when nothing was changed.
 */
export function usePageLayers(page: PageRef): Readonly<Record<string, boolean>> | undefined {
  const sourceKey = page.source.kind === "pdf" ? page.source.sourceKey : null;
  return useViewerState((s) =>
    sourceKey === null ? undefined : selectDoc(s)?.layerVisibility[sourceKey],
  );
}

const BLOCK_MESSAGES: Record<StructuralBlock, MessageKey> = {
  off: "structuralOff",
  loading: "loading",
  notPdf: "structuralNotPdf",
  encrypted: "structuralEncrypted",
  tooLarge: "structuralTooLarge",
  unreadable: "structuralUnreadable",
  unknownIds: "structuralUnknownIds",
};

/**
 * Why page, attachment and form controls are disabled (spec-hardening D-6), as their tooltip.
 *
 * @returns The translated reason, or undefined when structural changes are allowed.
 */
export function useStructuralBlockReason(): string | undefined {
  const { t } = useViewer();
  const block = useViewerState((s) =>
    structuralBlock(s.structuralSave, s.structuralInputs, s.hostXfdfClean, selectDoc(s)),
  );
  return block ? t(BLOCK_MESSAGES[block]) : undefined;
}

/**
 * Why Print is disabled (sign-record PR1): the PDF does not allow printing.
 *
 * @returns The translated reason, or undefined when printing is allowed.
 */
export function usePrintBlockReason(): string | undefined {
  const { controller, t } = useViewer();
  // The permissions live on the source, which changes together with the store's document.
  const denied = useViewerState(() => controller.printDenied());
  return denied ? t("printDenied") : undefined;
}

/**
 * Why "Flatten annotations…" is disabled (EF11), as its tooltip: no annotations, the host .xfdf did
 * not import cleanly, an image that is not PNG/JPEG or above the raster cap, or a PDF the annotated
 * export cannot rewrite (the gates of `canEmbedAnnotations` except unchanged pages).
 *
 * @param forProtect - The same reasons for "Protect document…" (P1): annotations are not needed, an
 *   encrypted PDF is already protected.
 * @returns The translated reason, or undefined when flattening is possible.
 */
export function useFlattenBlockReason(forProtect = false): string | undefined {
  const { t } = useViewer();
  const key = useViewerState((s): MessageKey | null => {
    const doc = selectDoc(s);
    // Protecting needs no annotations (sign-record P1).
    if (!doc || (doc.annotations.length === 0 && !forProtect)) return "flattenNoAnnotations";
    if (s.hostXfdfClean === null) return "loading";
    if (!s.hostXfdfClean) return "flattenUncleanXfdf";
    if (s.mode === "image") {
      if (!/\.(png|jpe?g|jfif)$/i.test(s.fileName)) return "flattenImageFormat";
      return doc.pages.some((p) => p.width * p.height > MAX_PIXELS) ? "flattenImageTooLarge" : null;
    }
    const inputs = s.structuralInputs;
    // A protected PDF opens the protection dialog instead (LC10a) and cannot be protected again (P1).
    if (inputs?.encrypted) return forProtect ? "protectAlready" : null;
    const block = structuralBlock("on", inputs, s.hostXfdfClean, doc);
    if (block === "loading") return "loading";
    const foreign = doc.annotations.some((a) => !a.flatten && inputs?.foreignIds.has(a.id));
    return block || inputs?.signed || foreign ? "flattenPdfBlocked" : null;
  });
  return key ? t(key) : undefined;
}
