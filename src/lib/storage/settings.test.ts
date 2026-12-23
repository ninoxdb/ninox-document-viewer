import { describe, expect, it } from "vitest";
import { DEFAULT_TOOL_STYLES } from "../tools";
import { DEFAULT_SETTINGS, parseSettings, resolveTheme } from "./settings";

describe("parseSettings", () => {
  it.each([undefined, null, "settings", 42, true])(
    "returns the defaults for the non-object value %j",
    (stored) => {
      expect(parseSettings(stored)).toEqual(DEFAULT_SETTINGS);
    },
  );

  it("returns the defaults for an empty object", () => {
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps every valid stored value", () => {
    const stored = {
      design: "modern",
      theme: "dark",
      locale: "it-IT",
      author: "Synthetic Author",
      nameDeclined: true,
      leftSidebar: { open: false, tab: "signatures", expanded: true },
      rightSidebar: { open: true, tab: "form" },
      leftSidebarWidth: 300,
      rightSidebarWidth: 400,
      thumbnailSize: 140,
      zoomMode: "custom",
      zoom: 2.5,
      showAnnotations: false,
      markdownView: "split",
      markdownScrollSync: false,
      textLineNumbers: true,
      ribbonTabs: "both",
      ribbonTools: "labels",
      tool: "pen",
      toolLocked: true,
      ribbonTab: "draw",
      commentsFilter: "mentions",
      protectedSave: "dontLock",
      closeAction: "save",
    };

    const settings = parseSettings(stored);

    expect(settings).toEqual({ ...stored, toolStyles: DEFAULT_TOOL_STYLES });
  });

  it("falls back to the default only for invalid entries", () => {
    const stored = { theme: "dark", design: "unknown", zoom: "big", leftSidebar: { open: false } };

    const settings = parseSettings(stored);

    expect(settings).toEqual({ ...DEFAULT_SETTINGS, theme: "dark" });
  });

  it.each([
    ["de", "de-DE"],
    ["en", "en-US"],
  ])("migrates the legacy language %j to %j", (locale, expected) => {
    expect(parseSettings({ locale }).locale).toBe(expected);
  });

  it.each([
    "auto",
    "en-US",
    "en-GB",
    "de-DE",
    "es-ES",
    "fr-FR",
    "it-IT",
    "ca-ES",
    "pl-PL",
    "ru-RU",
    "zh-CN",
    "zh-TW",
  ])("keeps the language preference %j", (locale) => {
    expect(parseSettings({ locale }).locale).toBe(locale);
  });

  it.each(["pt-BR", "es", 7])("falls back to automatic for the unknown language %j", (locale) => {
    expect(parseSettings({ locale }).locale).toBe("auto");
  });

  it.each([0.1, 8])("accepts the zoom boundary %d", (zoom) => {
    expect(parseSettings({ zoom }).zoom).toBe(zoom);
  });

  it.each([0, 0.09, 8.01])("rejects the out-of-range zoom %d", (zoom) => {
    expect(parseSettings({ zoom }).zoom).toBe(DEFAULT_SETTINGS.zoom);
  });

  it("accepts an author of 100 characters and rejects 101", () => {
    const accepted = parseSettings({ author: "a".repeat(100) });
    const rejected = parseSettings({ author: "a".repeat(101) });

    expect(accepted.author).toHaveLength(100);
    expect(rejected.author).toBe(DEFAULT_SETTINGS.author);
  });

  it("defaults an unknown Markdown view and a non-boolean scroll sync value", () => {
    const settings = parseSettings({ markdownView: "both", markdownScrollSync: "yes" });

    expect(settings.markdownView).toBe("preview");
    expect(settings.markdownScrollSync).toBe(true);
  });

  it("hides line numbers by default and for a non-boolean stored value", () => {
    expect(DEFAULT_SETTINGS.textLineNumbers).toBe(false);
    expect(parseSettings({ textLineNumbers: 1 }).textLineNumbers).toBe(false);
  });

  it("ignores unknown top-level keys", () => {
    const settings = parseSettings({ unknown: 1 });

    expect(settings).not.toHaveProperty("unknown");
  });

  it("keeps valid tool styles and defaults invalid or unknown ones", () => {
    const pen = { ...DEFAULT_TOOL_STYLES.pen, color: "#00FF00", dash: [2, 2] };
    const stored = {
      toolStyles: {
        pen,
        marker: { ...DEFAULT_TOOL_STYLES.marker, opacity: 2 },
        eraser: DEFAULT_TOOL_STYLES.pen,
      },
    };

    const { toolStyles } = parseSettings(stored);

    expect(toolStyles).toEqual({ ...DEFAULT_TOOL_STYLES, pen });
    expect(toolStyles).not.toHaveProperty("eraser");
  });

  it.each([
    ["a too small font size", { font: { ...DEFAULT_TOOL_STYLES.pen.font, size: 3 } }],
    ["more than eight dash entries", { dash: [1, 1, 1, 1, 1, 1, 1, 1, 1] }],
    ["a negative stroke width", { strokeWidth: -1 }],
    ["a short hex fill colour", { fillColor: "#FFF" }],
  ])("rejects a tool style with %s", (_label, override) => {
    const stored = { toolStyles: { pen: { ...DEFAULT_TOOL_STYLES.pen, ...override } } };

    expect(parseSettings(stored).toolStyles.pen).toEqual(DEFAULT_TOOL_STYLES.pen);
  });

  it.each([null, "styles", 1])("uses default tool styles when toolStyles is %j", (toolStyles) => {
    expect(parseSettings({ toolStyles }).toolStyles).toEqual(DEFAULT_TOOL_STYLES);
  });

  it("does not modify the default tool styles", () => {
    const before = structuredClone(DEFAULT_TOOL_STYLES);

    parseSettings({ toolStyles: { pen: { ...DEFAULT_TOOL_STYLES.pen, color: "#123456" } } });

    expect(DEFAULT_TOOL_STYLES).toEqual(before);
  });
});

describe("resolveTheme", () => {
  it("returns dark for the system preference when the OS prefers dark", () => {
    expect(resolveTheme("system", true)).toBe("dark");
  });

  it("returns light for the system preference when the OS prefers light", () => {
    expect(resolveTheme("system", false)).toBe("light");
  });

  it.each([
    ["light", true],
    ["light", false],
    ["dark", true],
    ["dark", false],
  ] as const)(
    "returns the explicit %s preference regardless of the OS (dark: %s)",
    (preference, dark) => {
      expect(resolveTheme(preference, dark)).toBe(preference);
    },
  );
});

describe("parseSettings ribbonTabs", () => {
  it('defaults to "labels"', () => {
    expect(DEFAULT_SETTINGS).toHaveProperty("ribbonTabs", "labels");
  });

  it.each([{}, { ribbonTabs: "badges" }, { ribbonTabs: 3 }, { ribbonTabs: null }])(
    'falls back to "labels" for the stored value %j without touching other settings',
    (stored) => {
      const settings = parseSettings({ theme: "dark", ...stored });

      expect(settings).toEqual({ ...DEFAULT_SETTINGS, theme: "dark" });
      expect(settings).toHaveProperty("ribbonTabs", "labels");
    },
  );

  it.each(["icons", "both"])("keeps the valid stored value %j", (ribbonTabs) => {
    expect(parseSettings({ ribbonTabs })).toHaveProperty("ribbonTabs", ribbonTabs);
  });
});

describe("parseSettings ribbonTools", () => {
  it('defaults to "icons" and falls back to it for an invalid value', () => {
    expect(DEFAULT_SETTINGS).toHaveProperty("ribbonTools", "icons");
    expect(parseSettings({ ribbonTools: "badges" })).toHaveProperty("ribbonTools", "icons");
  });

  it.each(["labels", "both"])("keeps the valid stored value %j", (ribbonTools) => {
    expect(parseSettings({ ribbonTools })).toHaveProperty("ribbonTools", ribbonTools);
  });
});

describe("parseSettings session state (tool, tool lock, ribbon tab, comments filter)", () => {
  it("starts with the select tool, no tool lock, the Annotate tab and all comments", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      tool: "select",
      toolLocked: false,
      ribbonTab: "annotate",
      commentsFilter: "all",
    });
  });

  it.each(["select", "pan", "square", "field-text"])("keeps the stored tool %j", (tool) => {
    expect(parseSettings({ tool })).toHaveProperty("tool", tool);
  });

  it.each(["view", "annotate", "draw", "insert", "forms"])(
    "keeps the stored ribbon tab %j",
    (ribbonTab) => {
      expect(parseSettings({ ribbonTab })).toHaveProperty("ribbonTab", ribbonTab);
    },
  );

  it.each(["all", "open", "mentions"])("keeps the stored comments filter %j", (commentsFilter) => {
    expect(parseSettings({ commentsFilter })).toHaveProperty("commentsFilter", commentsFilter);
  });

  it.each([
    ["tool", "magic-wand"],
    ["tool", 7],
    ["toolLocked", "yes"],
    ["ribbonTab", "colors"],
    ["ribbonTab", null],
    ["commentsFilter", "done"],
  ])(
    "falls back to the default for an invalid %s %j without touching other settings",
    (key, value) => {
      const stored = { theme: "dark", tool: "pen", ribbonTab: "draw", [key]: value };

      const settings = parseSettings(stored);

      expect(settings).toHaveProperty(key, DEFAULT_SETTINGS[key as keyof typeof DEFAULT_SETTINGS]);
      expect(settings.theme).toBe("dark");
      if (key !== "tool") expect(settings).toHaveProperty("tool", "pen");
      if (key !== "ribbonTab") expect(settings).toHaveProperty("ribbonTab", "draw");
    },
  );
});

describe("parseSettings right sidebar Versions tab (V5)", () => {
  it("keeps the stored tab id 'versions'", () => {
    const parsed = parseSettings({ rightSidebar: { open: true, tab: "versions" } });

    expect(parsed.rightSidebar).toEqual({ open: true, tab: "versions" });
  });
});

describe("parseSettings sidebar widths and thumbnail size (U2, U3)", () => {
  it("defaults to today's widths and fit-width thumbnails", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      leftSidebarWidth: 264,
      rightSidebarWidth: 312,
      thumbnailSize: "fit",
    });
  });

  it.each([
    ["leftSidebarWidth", 160],
    ["leftSidebarWidth", 480],
    ["rightSidebarWidth", 240],
    ["rightSidebarWidth", 560],
    ["thumbnailSize", "fit"],
    ["thumbnailSize", 80],
    ["thumbnailSize", 300],
  ])("keeps the stored %s %j", (key, value) => {
    expect(parseSettings({ [key]: value })).toHaveProperty(key, value);
  });

  it.each([
    ["leftSidebarWidth", 159],
    ["leftSidebarWidth", 481],
    ["leftSidebarWidth", "300"],
    ["rightSidebarWidth", 239],
    ["rightSidebarWidth", 561],
    ["rightSidebarWidth", null],
    ["thumbnailSize", 79],
    ["thumbnailSize", 301],
    ["thumbnailSize", "large"],
  ])("falls back to the default for an invalid %s %j", (key, value) => {
    expect(parseSettings({ [key]: value })).toHaveProperty(
      key,
      DEFAULT_SETTINGS[key as keyof typeof DEFAULT_SETTINGS],
    );
  });
});

describe("parseSettings protectedSave (spec-live-check-1 LC10b)", () => {
  it("defaults to 'ask'", () => {
    expect(parseSettings({})).toMatchObject({ protectedSave: "ask" });
  });

  it.each(["ask", "lock", "dontLock"])("keeps the stored value %s", (protectedSave) => {
    expect(parseSettings({ protectedSave })).toMatchObject({ protectedSave });
  });

  it.each(["always", 1, null])("falls back to 'ask' for the invalid value %j", (protectedSave) => {
    expect(parseSettings({ protectedSave })).toMatchObject({ protectedSave: "ask" });
  });
});

describe("parseSettings closeAction (spec-close-language CL1)", () => {
  it("defaults to 'ask'", () => {
    expect(parseSettings({})).toMatchObject({ closeAction: "ask" });
    expect(DEFAULT_SETTINGS).toMatchObject({ closeAction: "ask" });
  });

  it.each(["ask", "save"])("keeps the stored value %s", (closeAction) => {
    expect(parseSettings({ closeAction })).toMatchObject({ closeAction });
  });

  it.each(["never", "discard", 1, null, true])(
    "reads the unknown value %j as 'ask'",
    (closeAction) => {
      expect(parseSettings({ closeAction })).toMatchObject({ closeAction: "ask" });
    },
  );

  it("keeps closeAction when another entry is invalid", () => {
    expect(parseSettings({ closeAction: "save", zoom: "big" })).toMatchObject({
      closeAction: "save",
      zoom: DEFAULT_SETTINGS.zoom,
    });
  });
});
