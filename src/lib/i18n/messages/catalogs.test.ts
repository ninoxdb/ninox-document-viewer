import { describe, expect, it } from "vitest";
import { LOCALE_TAGS } from "../locales";
import { CATALOGS, type Message, type MessageKey, type Messages } from "../translate";
import { enUS } from "./en-US";

const KEYS = Object.keys(enUS) as MessageKey[];

/** Every text of a message: the string itself or each plural form. */
const textsOf = (message: Message): string[] =>
  typeof message === "string" ? [message] : Object.values(message);

const placeholdersOf = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe.each(LOCALE_TAGS)("catalog %s", (locale) => {
  const messages = CATALOGS[locale];

  it("has exactly the keys of the source catalog", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
  });

  it("has no empty texts", () => {
    for (const key of KEYS) {
      for (const text of textsOf(messages[key])) expect(text.trim(), key).not.toBe("");
    }
  });

  it("keeps the placeholders of every message", () => {
    for (const key of KEYS) {
      const expected = placeholdersOf(textsOf(enUS[key])[0]);
      for (const text of textsOf(messages[key]))
        expect(placeholdersOf(text), key).toEqual(expected);
    }
  });

  it("has plural forms exactly where the source catalog has them", () => {
    for (const key of KEYS) expect(typeof messages[key], key).toBe(typeof enUS[key]);
  });
});

/** spec-close-language LG1/E4: the plural categories each new catalog must use, no more, no less. */
describe.each([
  ["pl-PL", ["few", "many", "one", "other"]],
  ["ru-RU", ["few", "many", "one", "other"]],
  ["zh-CN", ["other"]],
  ["zh-TW", ["other"]],
  ["ca-ES", ["one", "other"]],
])("plural forms of catalog %s", (locale, forms) => {
  const messages = (CATALOGS as Record<string, Messages | undefined>)[locale];
  const pluralKeys = KEYS.filter((key) => typeof enUS[key] !== "string");

  it("is registered", () => {
    expect(messages).toBeDefined();
  });

  it(`has exactly the forms ${forms.join("/")} in every plural message`, () => {
    expect(pluralKeys.length).toBeGreaterThan(0);
    for (const key of pluralKeys) {
      const message = messages?.[key];
      expect(typeof message, key).toBe("object");
      expect(Object.keys(message as object).sort(), key).toEqual(forms);
    }
  });
});
