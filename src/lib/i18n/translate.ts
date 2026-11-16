import type { Locale } from "./locales";
import { ca } from "./messages/ca";
import { de } from "./messages/de";
import { enGB } from "./messages/en-GB";
import { enUS } from "./messages/en-US";
import { es } from "./messages/es";
import { fr } from "./messages/fr";
import { it } from "./messages/it";
import { pl } from "./messages/pl";
import { ru } from "./messages/ru";
import { zhCN } from "./messages/zh-CN";
import { zhTW } from "./messages/zh-TW";

/** Forms of a message that depends on `{count}`, by CLDR plural category; `other` is the fallback. */
export type PluralMessage = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/** One UI text: plain, or with plural forms. */
export type Message = string | PluralMessage;

/** Message keys of the UI. */
export type MessageKey = keyof typeof enUS;

/** A complete catalog of one language; a key has plural forms exactly where English has them. */
export type Messages = {
  [K in MessageKey]: (typeof enUS)[K] extends string ? string : PluralMessage;
};

/** Translation function bound to one language. */
export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** The catalog of every supported language. */
export const CATALOGS: Record<Locale, Messages> = {
  "en-US": enUS,
  "en-GB": { ...enUS, ...enGB },
  "de-DE": de,
  "es-ES": es,
  "fr-FR": fr,
  "it-IT": it,
  "ca-ES": ca,
  "pl-PL": pl,
  "ru-RU": ru,
  "zh-CN": zhCN,
  "zh-TW": zhTW,
};

/**
 * Creates a translation function.
 *
 * @param locale - UI language.
 * @returns Function that looks up a message, picks the plural form for `params.count` and fills
 *   `{placeholders}`.
 * @example
 * createTranslator("de-DE")("pageOf", { current: 1, total: 3 }); // "1 von 3"
 * createTranslator("en-US")("replyCount", { count: 1 }); // "1 reply"
 */
export function createTranslator(locale: Locale): Translate {
  const messages: Record<MessageKey, Message> = CATALOGS[locale];
  const plurals = new Intl.PluralRules(locale);
  return (key, params) => {
    const message = messages[key];
    const text =
      typeof message === "string"
        ? message
        : (message[plurals.select(Number(params?.count))] ?? message.other);
    if (!params) return text;
    return text.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
  };
}
