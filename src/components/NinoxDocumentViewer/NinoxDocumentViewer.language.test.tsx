/**
 * spec-close-language (rev cc70742747d5) LG2 / LG3, viewer side:
 * - LG2 `languageFixed`: the Settings language field is hidden, a stored `settings.locale` is ignored and kept
 *   unchanged, and only the host locale is resolved (no browser languages; pt -> en-US even with a German browser).
 * - LG3 without `languageFixed`: the stored locale wins and the selector lists Automatic + all 11 languages.
 * The UI language is read from the root `lang` attribute (the resolved locale tag).
 */
import { act, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "../../lib/storage/kvStore";
import { DEFAULT_SETTINGS, SETTINGS_KEY } from "../../lib/storage/settings";
import { flush, makePdf, renderViewer } from "../../test/renderViewer";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

type LanguageProps = NinoxDocumentViewerProps & { languageFixed?: boolean };

const ALL_LANGUAGES = [
  "English (US)",
  "English (UK)",
  "Deutsch",
  "Español",
  "Français",
  "Italiano",
  "Català",
  "Polski",
  "Русский",
  "简体中文",
  "繁體中文",
];

async function open(props: Partial<LanguageProps>, storedLocale?: string) {
  const storage = createMemoryStore();
  if (storedLocale) await storage.set(SETTINGS_KEY, { ...DEFAULT_SETTINGS, locale: storedLocale });
  const viewer = await renderViewer({
    file: { bytes: await makePdf(), name: "doc.pdf" },
    storage,
    ...props,
  } as NinoxDocumentViewerProps);
  await flush();
  return { viewer, storage };
}

const uiLanguage = () => document.querySelector(".ndv")?.getAttribute("lang");

function browserLanguages(languages: string[]) {
  vi.spyOn(window.navigator, "languages", "get").mockReturnValue(languages);
}

/** Opens Settings through the store, so it works whatever the UI language is. */
async function openSettings(viewer: {
  store: { getState(): { openDialog(kind: "settings"): void } };
}) {
  act(() => viewer.store.getState().openDialog("settings"));
  await flush();
  return document.querySelector<HTMLElement>("dialog[open]")!;
}

/** The language select, found by its options so the label language does not matter. */
const languageSelect = (dialog: HTMLElement) =>
  dialog.querySelector('option[value="de-DE"]')?.closest("select") ?? null;

afterEach(() => vi.restoreAllMocks());

describe("NinoxDocumentViewer language (spec LG)", { timeout: 30000 }, () => {
  describe("LG2 languageFixed", () => {
    it("ignores a stored locale and uses the host locale", async () => {
      browserLanguages(["en-US"]);
      await open({ locale: "en", languageFixed: true }, "it-IT");

      expect(uiLanguage()).toBe("en-US");
    });

    it("hides the language field in Settings", async () => {
      browserLanguages(["en-US"]);
      const { viewer } = await open({ locale: "en", languageFixed: true }, "it-IT");

      const dialog = await openSettings(viewer);

      expect(dialog).toBeTruthy();
      expect(languageSelect(dialog)).toBeNull();
    });

    it("keeps the stored locale unchanged when other settings are saved", async () => {
      browserLanguages(["en-US"]);
      const { viewer, storage } = await open({ locale: "en", languageFixed: true }, "it-IT");

      act(() => viewer.store.getState().updateSettings({ theme: "dark" }));
      await flush(400); // settings are written 300 ms after the last change

      expect(viewer.store.getState().settings.theme).toBe("dark");
      expect(await storage.get(SETTINGS_KEY)).toMatchObject({ theme: "dark", locale: "it-IT" });
    });

    it("resolves only the host locale: pt falls back to en-US even with a German browser", async () => {
      browserLanguages(["de-DE", "de"]);
      await open({ locale: "pt", languageFixed: true });

      expect(uiLanguage()).toBe("en-US");
    });

    it.each([
      ["zh-CN", "zh-CN"],
      ["zh-TW", "zh-TW"],
      ["pl", "pl-PL"],
      ["en-GB", "en-GB"],
    ])("uses the host locale %s as %s", async (locale, expected) => {
      browserLanguages(["de-DE"]);
      await open({ locale, languageFixed: true });

      expect(uiLanguage()).toBe(expected);
    });
  });

  describe("LG3 without languageFixed (standalone)", () => {
    it("the stored locale still wins over the host locale", async () => {
      browserLanguages(["en-US"]);
      await open({ locale: "en" }, "it-IT");

      expect(uiLanguage()).toBe("it-IT");
    });

    it("an unsupported host locale still falls back to the browser languages", async () => {
      browserLanguages(["de-DE"]);
      await open({ locale: "pt" });

      expect(uiLanguage()).toBe("de-DE");
    });

    it("the Settings language select lists Automatic and all 11 languages", async () => {
      browserLanguages(["en-US"]);
      const { viewer } = await open({});
      const dialog = await openSettings(viewer);

      const select = within(dialog).getByRole("combobox", {
        name: "Language",
      }) as HTMLSelectElement;

      expect([...select.options].map((o) => o.textContent?.trim())).toEqual([
        "Automatic",
        ...ALL_LANGUAGES,
      ]);
    });
  });
});
