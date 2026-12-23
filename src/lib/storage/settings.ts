import { z } from "zod";
import { LOCALE_TAGS } from "../i18n/locales";
import {
  DEFAULT_TOOL_STYLES,
  STYLED_TOOLS,
  TAB_TOOLS,
  type RibbonTab,
  type StyledTool,
  type Tool,
  type ToolStyle,
} from "../tools";

/** Visual design family. */
export type Design = "classic" | "modern";
/** Colour scheme; `system` follows the OS. */
export type ThemePreference = "light" | "dark" | "system";
/** Tabs of the left sidebar. */
export type LeftTab = "pages" | "outline" | "layers" | "bookmarks" | "attachments" | "signatures";
/** Tabs of the right sidebar. */
export type RightTab = "style" | "comments" | "form" | "versions";
/** How the zoom level follows the window size; `auto` fits the width but never exceeds 125 %. */
export type ZoomMode = "auto" | "fit-width" | "fit-page" | "custom";
/** What the text view shows for Markdown files: the source, the rendered preview, or both. */
export type MarkdownView = "source" | "preview" | "split";
/**
 * How the ribbon tabs or the tool buttons render. Tabs in `labels` and `both` fall back to icons
 * when they do not fit; the toolbar scrolls instead.
 */
export type RibbonTabs = "labels" | "icons" | "both";
/** Which annotations the comments panel lists; `mentions` are those mentioning the author. */
export type CommentsFilter = "all" | "open" | "mentions";

const RIBBON_TOOLS = new Set<unknown>(Object.values(TAB_TOOLS).flat());

// Languages stored before regional variants existed.
const LEGACY_LOCALES: Record<string, string> = { de: "de-DE", en: "en-US" };

const localeSchema = z.preprocess(
  (value) =>
    typeof value === "string" && Object.hasOwn(LEGACY_LOCALES, value)
      ? LEGACY_LOCALES[value]
      : value,
  z.enum(["auto", ...LOCALE_TAGS]),
);

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const toolStyleSchema = z.object({
  color: hex,
  fillColor: hex.nullable(),
  opacity: z.number().min(0).max(1),
  strokeWidth: z.number().min(0).max(100),
  dash: z.array(z.number().min(0)).max(8),
  font: z.object({
    family: z.enum(["Helvetica", "Times", "Courier"]),
    size: z.number().min(4).max(200),
    bold: z.boolean(),
    italic: z.boolean(),
  }),
  textColor: hex,
});

const settingsSchema = z.object({
  design: z.enum(["classic", "modern"]),
  theme: z.enum(["light", "dark", "system"]),
  locale: localeSchema,
  author: z.string().max(100),
  /** "Not now" was chosen when the Comments panel asked for a name (#120). */
  nameDeclined: z.boolean(),
  leftSidebar: z.object({
    open: z.boolean(),
    tab: z.enum(["pages", "outline", "layers", "bookmarks", "attachments", "signatures"]),
    expanded: z.boolean(),
  }),
  rightSidebar: z.object({
    open: z.boolean(),
    tab: z.enum(["style", "comments", "form", "versions"]),
  }),
  /** Width of the left panel (without the icon rail) in px (U2). */
  leftSidebarWidth: z.number().int().min(160).max(480),
  /** Width of the right sidebar in px (U2). */
  rightSidebarWidth: z.number().int().min(240).max(560),
  /** Page thumbnails: fit the panel width, or a fixed width in px (U3). */
  thumbnailSize: z.union([z.literal("fit"), z.number().int().min(80).max(300)]),
  zoomMode: z.enum(["auto", "fit-width", "fit-page", "custom"]),
  zoom: z.number().min(0.1).max(8),
  showAnnotations: z.boolean(),
  markdownView: z.enum(["source", "preview", "split"]),
  /** Split view keeps source and preview scrolled to the same block. */
  markdownScrollSync: z.boolean(),
  /** Show line numbers in the text editor. */
  textLineNumbers: z.boolean(),
  /** Ribbon tabs as text, icons or both. */
  ribbonTabs: z.enum(["labels", "icons", "both"]),
  /** Toolbar buttons as text, icons or both. */
  ribbonTools: z.enum(["labels", "icons", "both"]),
  /** Active tool, restored when a document opens (see `restoredTool`). */
  tool: z.custom<Tool>((value) => RIBBON_TOOLS.has(value)),
  /** Keep the tool after creating an annotation. */
  toolLocked: z.boolean(),
  /** Selected ribbon tab. */
  ribbonTab: z.enum(["view", "annotate", "draw", "insert", "sign", "forms"] satisfies RibbonTab[]),
  /** Filter of the comments panel. */
  commentsFilter: z.enum(["all", "open", "mentions"] satisfies CommentsFilter[]),
  /** What to do when stamps could not be made permanent on save (LC10b), per device. */
  protectedSave: z.enum(["ask", "lock", "dontLock"]),
  /** Closing with unsaved changes: ask Save / Don't save / Cancel, or save as before (CL1), per device. */
  closeAction: z.enum(["ask", "save"]),
  toolStyles: z.record(z.string(), toolStyleSchema),
});

/** Everything the viewer remembers between sessions. */
export type ViewerSettings = Omit<z.infer<typeof settingsSchema>, "toolStyles"> & {
  toolStyles: Record<StyledTool, ToolStyle>;
};

/** Settings used on first start. */
export const DEFAULT_SETTINGS: ViewerSettings = {
  design: "classic",
  theme: "light",
  locale: "auto",
  author: "",
  nameDeclined: false,
  leftSidebar: { open: true, tab: "pages", expanded: false },
  rightSidebar: { open: false, tab: "style" },
  leftSidebarWidth: 264,
  rightSidebarWidth: 312,
  thumbnailSize: "fit",
  zoomMode: "auto",
  zoom: 1,
  showAnnotations: true,
  markdownView: "preview",
  markdownScrollSync: true,
  textLineNumbers: false,
  ribbonTabs: "labels",
  ribbonTools: "icons",
  tool: "select",
  toolLocked: false,
  ribbonTab: "annotate",
  commentsFilter: "all",
  protectedSave: "ask",
  closeAction: "ask",
  toolStyles: DEFAULT_TOOL_STYLES,
};

/** Storage key of the settings record. */
export const SETTINGS_KEY = "settings";

/**
 * Validates stored settings, keeping every valid top-level entry and falling
 * back to defaults for the rest, so one bad value never resets everything.
 *
 * @param stored - Whatever was read from storage.
 * @returns Complete, valid settings.
 */
export function parseSettings(stored: unknown): ViewerSettings {
  if (typeof stored !== "object" || stored === null) return DEFAULT_SETTINGS;
  const record = stored as Record<string, unknown>;
  const result: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [key, schema] of Object.entries(settingsSchema.shape)) {
    if (key === "toolStyles") continue;
    const parsed = schema.safeParse(record[key]);
    if (parsed.success) result[key] = parsed.data;
  }
  const toolStyles = { ...DEFAULT_TOOL_STYLES };
  const storedStyles = record.toolStyles;
  if (typeof storedStyles === "object" && storedStyles !== null) {
    for (const tool of STYLED_TOOLS) {
      const parsed = toolStyleSchema.safeParse((storedStyles as Record<string, unknown>)[tool]);
      if (parsed.success) toolStyles[tool] = parsed.data;
    }
  }
  result.toolStyles = toolStyles;
  return result as ViewerSettings;
}

/**
 * Resolves the `system` theme preference.
 *
 * @param preference - Stored preference.
 * @param systemDark - Whether the OS prefers a dark scheme.
 * @returns The concrete theme to render.
 */
export function resolveTheme(preference: ThemePreference, systemDark: boolean): "light" | "dark" {
  if (preference === "system") return systemDark ? "dark" : "light";
  return preference;
}
