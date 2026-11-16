/** Supported UI languages as BCP 47 tags. The region also drives date and number formats. */
export const LOCALE_TAGS = [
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
] as const;

/** A supported UI language. */
export type Locale = (typeof LOCALE_TAGS)[number];

/** Each language's name in that language, as offered in the settings. */
export const LOCALE_LABELS: Record<Locale, string> = {
  "en-US": "English (US)",
  "en-GB": "English (UK)",
  "de-DE": "Deutsch",
  "es-ES": "Español",
  "fr-FR": "Français",
  "it-IT": "Italiano",
  "ca-ES": "Català",
  "pl-PL": "Polski",
  "ru-RU": "Русский",
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
};

// Regions whose English follows British spelling and date order.
const BRITISH_ENGLISH_REGIONS = new Set(["gb", "ie", "au", "nz", "in", "za"]);

// Language used for a tag whose region has no catalog of its own (es-MX → es-ES).
const LANGUAGE_DEFAULTS = new Map<string, Locale>([
  ["en", "en-US"],
  ["de", "de-DE"],
  ["es", "es-ES"],
  ["fr", "fr-FR"],
  ["it", "it-IT"],
  ["ca", "ca-ES"],
  ["pl", "pl-PL"],
  ["ru", "ru-RU"],
  ["zh", "zh-CN"],
]);

// Chinese tags that mean Traditional script (script subtag or region); every other zh tag is Simplified.
const TRADITIONAL_CHINESE = new Set(["hant", "tw", "hk", "mo"]);

const isBritishEnglish = (subtags: string[]) =>
  subtags[0] === "en" && subtags.slice(1).some((subtag) => BRITISH_ENGLISH_REGIONS.has(subtag));

function matchLocale(tag: string): Locale | undefined {
  const subtags = tag.trim().toLowerCase().split(/[-_]/);
  const exact = LOCALE_TAGS.find((locale) => locale.toLowerCase() === subtags.join("-"));
  if (exact) return exact;
  const [language, ...rest] = subtags;
  if (isBritishEnglish(subtags)) return "en-GB";
  if (language === "zh" && rest.some((subtag) => TRADITIONAL_CHINESE.has(subtag))) return "zh-TW";
  return LANGUAGE_DEFAULTS.get(language);
}

/**
 * The host language to pass as `locale` with `languageFixed`: English becomes en-GB when one of the
 * browser languages is British English, so day-first dates follow the browser region.
 *
 * @param language - The host app's language (any BCP 47 tag).
 * @param browserLanguages - `navigator.languages`.
 * @returns `en-GB` for English with a British browser language, otherwise `language` unchanged.
 * @example
 * hostLocaleFor("en", ["de-DE", "en-IE"]); // "en-GB"
 */
export function hostLocaleFor(language: string, browserLanguages: readonly string[]): string {
  return language === "en" &&
    browserLanguages.some((tag) => isBritishEnglish(tag.trim().toLowerCase().split(/[-_]/)))
    ? "en-GB"
    : language;
}

/**
 * Picks the UI language.
 *
 * @param preference - The user's stored choice; `auto` negotiates from the other inputs.
 * @param hostLocale - Default language of the embedding app (any BCP 47 tag), tried first.
 * @param browserLanguages - `navigator.languages`, tried in order.
 * @returns The first supported match, with regional fallback (en-AU → en-GB, es-MX → es-ES);
 *   `en-US` when nothing matches.
 * @example
 * resolveLocale("auto", undefined, ["fr-FR", "it-CH"]); // "it-IT"
 */
export function resolveLocale(
  preference: "auto" | Locale,
  hostLocale: string | undefined,
  browserLanguages: readonly string[],
): Locale {
  if (preference !== "auto") return preference;
  const candidates = hostLocale ? [hostLocale, ...browserLanguages] : browserLanguages;
  for (const tag of candidates) {
    const match = matchLocale(tag);
    if (match) return match;
  }
  return "en-US";
}
