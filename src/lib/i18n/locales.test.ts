import { describe, expect, it } from "vitest";
import * as viewerPackage from "../../index";
import { LOCALE_LABELS, LOCALE_TAGS, resolveLocale } from "./locales";

/** Public helper of the viewer package (spec-close-language LG2); read loosely so the file loads before it exists. */
const hostLocaleFor = (language: string, browserLanguages: readonly string[]): string =>
  (
    viewerPackage as unknown as Record<string, (l: string, b: readonly string[]) => string>
  ).hostLocaleFor(language, browserLanguages);

describe("LOCALE_TAGS", () => {
  it("lists every supported language once", () => {
    expect([...LOCALE_TAGS].sort()).toEqual([
      "ca-ES",
      "de-DE",
      "en-GB",
      "en-US",
      "es-ES",
      "fr-FR",
      "it-IT",
      "pl-PL",
      "ru-RU",
      "zh-CN",
      "zh-TW",
    ]);
  });

  it("has a label for every language", () => {
    expect(Object.keys(LOCALE_LABELS).sort()).toEqual([...LOCALE_TAGS].sort());
  });

  it("labels the new languages in their own language (LG1)", () => {
    expect(LOCALE_LABELS).toMatchObject({
      "ca-ES": "Català",
      "pl-PL": "Polski",
      "ru-RU": "Русский",
      "zh-CN": "简体中文",
      "zh-TW": "繁體中文",
    });
  });
});

describe("resolveLocale new languages (spec-close-language LG1)", () => {
  it.each([
    ["ca", "ca-ES"],
    ["ca-ES", "ca-ES"],
    ["ca-AD", "ca-ES"],
    ["pl", "pl-PL"],
    ["pl-PL", "pl-PL"],
    ["ru", "ru-RU"],
    ["ru-RU", "ru-RU"],
    ["ru-UA", "ru-RU"],
    ["zh", "zh-CN"],
    ["zh-cn", "zh-CN"],
    ["zh-CN", "zh-CN"],
    ["zh-hans", "zh-CN"],
    ["zh-Hans", "zh-CN"],
    ["zh-sg", "zh-CN"],
    ["zh-tw", "zh-TW"],
    ["zh_TW", "zh-TW"],
    ["zh-hk", "zh-TW"],
    ["zh-HK", "zh-TW"],
    ["zh-mo", "zh-TW"],
    ["zh-hant", "zh-TW"],
    ["zh-Hant", "zh-TW"],
  ])("maps the host language %s to %s", (tag, expected) => {
    expect(resolveLocale("auto", tag, [])).toBe(expected);
  });

  it.each([
    ["zh-HK", "zh-TW"],
    ["zh-SG", "zh-CN"],
    ["pl-PL", "pl-PL"],
  ])("maps the browser language %s to %s", (tag, expected) => {
    expect(resolveLocale("auto", undefined, [tag])).toBe(expected);
  });

  it("still maps Portuguese to American English", () => {
    expect(resolveLocale("auto", "pt", [])).toBe("en-US");
  });
});

describe("hostLocaleFor (spec-close-language LG2)", () => {
  it.each([
    [["en-GB"], "en-GB"],
    [["en-AU", "en"], "en-GB"],
    [["de-DE", "en-IE"], "en-GB"],
  ])("returns en-GB for host en with the browser languages %j", (browser, expected) => {
    expect(hostLocaleFor("en", browser)).toBe(expected);
  });

  it.each([[["en-US"]], [["en-US", "en"]], [["en-CA"]], [["de-DE"]], [[]]])(
    "returns plain en for host en with the browser languages %j",
    (browser) => {
      expect(hostLocaleFor("en", browser)).toBe("en");
    },
  );

  it.each(["de", "fr", "it", "es", "ca", "pl", "ru", "zh-CN", "zh-TW", "pt"])(
    "returns %s unchanged, even with a British browser",
    (language) => {
      expect(hostLocaleFor(language, ["en-GB"])).toBe(language);
    },
  );
});

describe("resolveLocale", () => {
  it("returns an explicit preference unchanged", () => {
    expect(resolveLocale("it-IT", "de", ["en-US"])).toBe("it-IT");
  });

  it("prefers the host language over the browser languages", () => {
    expect(resolveLocale("auto", "de", ["es-ES"])).toBe("de-DE");
  });

  it("uses the browser languages when the host language is not supported", () => {
    expect(resolveLocale("auto", "pt-BR", ["es-ES"])).toBe("es-ES");
  });

  it("uses the browser languages when no host language is given", () => {
    expect(resolveLocale("auto", undefined, ["it-IT"])).toBe("it-IT");
  });

  it("respects the order of the browser languages", () => {
    expect(resolveLocale("auto", undefined, ["en-US", "de-DE"])).toBe("en-US");
  });

  it("skips unsupported browser languages", () => {
    expect(resolveLocale("auto", undefined, ["pt-PT", "nl", "DE-at"])).toBe("de-DE");
  });

  it("matches tags regardless of case and separator", () => {
    expect(resolveLocale("auto", undefined, ["EN_gb"])).toBe("en-GB");
  });

  it("maps Commonwealth English to British English", () => {
    expect(resolveLocale("auto", undefined, ["en-AU"])).toBe("en-GB");
  });

  it("maps other English variants to American English", () => {
    expect(resolveLocale("auto", undefined, ["en-CA"])).toBe("en-US");
  });

  it("maps a bare language tag to its default region", () => {
    expect(resolveLocale("auto", undefined, ["en"])).toBe("en-US");
  });

  it("maps Latin American Spanish to Spanish", () => {
    expect(resolveLocale("auto", undefined, ["es-MX"])).toBe("es-ES");
  });

  it("maps Canadian French to French", () => {
    expect(resolveLocale("auto", undefined, ["fr-CA"])).toBe("fr-FR");
  });

  it("maps Swiss Italian to Italian", () => {
    expect(resolveLocale("auto", undefined, ["it-CH"])).toBe("it-IT");
  });

  it("ignores tags that only look like object properties", () => {
    expect(resolveLocale("auto", "constructor", ["toString-x"])).toBe("en-US");
  });

  it("falls back to American English when nothing matches", () => {
    expect(resolveLocale("auto", "nl", ["ja-JP"])).toBe("en-US");
  });

  it("falls back to American English when no languages are known", () => {
    expect(resolveLocale("auto", undefined, [])).toBe("en-US");
  });
});
