import { describe, expect, it } from "vitest";
import { createTranslator } from "./translate";

describe("createTranslator", () => {
  it("returns the American English message", () => {
    const t = createTranslator("en-US");

    expect(t("open")).toBe("Open");
  });

  it("returns the German message", () => {
    const t = createTranslator("de-DE");

    expect(t("open")).toBe("Öffnen");
  });

  it("returns the Spanish message", () => {
    const t = createTranslator("es-ES");

    expect(t("open")).toBe("Abrir");
  });

  it("returns the French message", () => {
    const t = createTranslator("fr-FR");

    expect(t("open")).toBe("Ouvrir");
  });

  it("returns the Italian message", () => {
    const t = createTranslator("it-IT");

    expect(t("open")).toBe("Apri");
  });

  it("returns British spelling where it differs", () => {
    const t = createTranslator("en-GB");

    expect(t("color")).toBe("Colour");
  });

  it("falls back to American English for British messages that are spelled the same", () => {
    const t = createTranslator("en-GB");

    expect(t("open")).toBe("Open");
  });

  it("fills placeholders from the parameters", () => {
    const t = createTranslator("de-DE");

    expect(t("pageOf", { current: 1, total: 3 })).toBe("1 von 3");
  });

  it("leaves placeholders without a matching parameter in place", () => {
    const t = createTranslator("en-US");

    expect(t("pageOf", { current: 2 })).toBe("2 of {total}");
  });

  it("leaves placeholders in place when no parameters are given", () => {
    const t = createTranslator("en-US");

    expect(t("pageOf")).toBe("{current} of {total}");
  });

  it("ignores extra parameters", () => {
    const t = createTranslator("en-US");

    expect(t("open", { unused: "x" })).toBe("Open");
  });

  it("uses the singular form for a count of one", () => {
    const t = createTranslator("en-US");

    expect(t("annotationCount", { count: 1 })).toBe("1 annotation");
  });

  it("uses the plural form for a count of two", () => {
    const t = createTranslator("en-US");

    expect(t("annotationCount", { count: 2 })).toBe("2 annotations");
  });

  it("uses the plural form for a count of zero in English", () => {
    const t = createTranslator("en-US");

    expect(t("annotationCount", { count: 0 })).toBe("0 annotations");
  });

  it("selects German plural forms", () => {
    const t = createTranslator("de-DE");

    expect([t("replyCount", { count: 1 }), t("replyCount", { count: 3 })]).toEqual([
      "1 Antwort",
      "3 Antworten",
    ]);
  });

  it("selects Spanish plural forms", () => {
    const t = createTranslator("es-ES");

    expect([t("replyCount", { count: 1 }), t("replyCount", { count: 3 })]).toEqual([
      "1 respuesta",
      "3 respuestas",
    ]);
  });

  it("selects French plural forms, with zero in the singular", () => {
    const t = createTranslator("fr-FR");

    expect([0, 1, 2].map((count) => t("replyCount", { count }))).toEqual([
      "0 réponse",
      "1 réponse",
      "2 réponses",
    ]);
  });

  it("selects Italian plural forms", () => {
    const t = createTranslator("it-IT");

    expect([t("replyCount", { count: 1 }), t("replyCount", { count: 3 })]).toEqual([
      "1 risposta",
      "3 risposte",
    ]);
  });

  it("falls back to the other form for a category the message does not define", () => {
    const t = createTranslator("es-ES");

    // CLDR puts one million into Spanish "many", which the catalog leaves to "other".
    expect(t("replyCount", { count: 1_000_000 })).toBe("1000000 respuestas");
  });

  it("uses the other form when no count is given", () => {
    const t = createTranslator("en-US");

    expect(t("replyCount")).toBe("{count} replies");
  });

  it("accepts the count as text", () => {
    const t = createTranslator("en-US");

    expect(t("replyCount", { count: "1" })).toBe("1 reply");
  });
});
