import { describe, expect, it } from "vitest";
import {
  codeFenceLanguage,
  isHtmlFileName,
  languageLabel,
  supportsFolding,
  TEXT_FILE_ACCEPT,
  textFormats,
  textLanguageFor,
  type TextLanguage,
} from "./languages";

describe("textLanguageFor", () => {
  it.each<[string, TextLanguage]>([
    ["notes.txt", "plaintext"],
    ["server.log", "plaintext"],
    ["table.csv", "plaintext"],
    ["README.md", "markdown"],
    ["data.json", "json"],
    ["index.html", "xml"],
    ["config.yml", "yaml"],
    ["settings.toml", "ini"],
    ["app.mjs", "javascript"],
    ["view.tsx", "typescript"],
    ["main.py", "python"],
    ["Program.cs", "csharp"],
    ["lib.rs", "rust"],
    ["deploy.sh", "bash"],
    ["fix.patch", "diff"],
  ])("maps %s to %s", (name, language) => {
    expect(textLanguageFor(name)).toBe(language);
  });

  it("ignores the case of the extension", () => {
    expect(textLanguageFor("NOTES.MD")).toBe("markdown");
  });

  it("uses only the last extension", () => {
    expect(textLanguageFor("archive.md.zip")).toBeNull();
  });

  it("recognises a dot file by the name after the dot", () => {
    expect(textLanguageFor(".env")).toBe("ini");
  });

  it("returns null for a name without extension", () => {
    expect(textLanguageFor("Makefile")).toBeNull();
  });

  it("returns null for an empty name", () => {
    expect(textLanguageFor("")).toBeNull();
  });

  it("returns null for an unknown extension", () => {
    expect(textLanguageFor("photo.jpg")).toBeNull();
  });

  it("does not resolve Object.prototype members", () => {
    expect(textLanguageFor("file.constructor")).toBeNull();
  });
});

describe("codeFenceLanguage", () => {
  it.each<[string, TextLanguage]>([
    ["typescript", "typescript"],
    ["ts", "typescript"],
    ["JSON", "json"],
    ["html", "xml"],
    ["shell", "bash"],
    ["console", "bash"],
    ["c#", "csharp"],
    ["golang", "go"],
    ["text", "plaintext"],
  ])("maps %s to %s", (info, language) => {
    expect(codeFenceLanguage(info)).toBe(language);
  });

  it("uses only the first word of the info string", () => {
    expect(codeFenceLanguage("  js title=example.js")).toBe("javascript");
  });

  it("returns plaintext for an empty info string", () => {
    expect(codeFenceLanguage("")).toBe("plaintext");
  });

  it("returns plaintext for an unknown language", () => {
    expect(codeFenceLanguage("cobol")).toBe("plaintext");
  });

  it("does not resolve Object.prototype members", () => {
    expect(codeFenceLanguage("constructor")).toBe("plaintext");
  });
});

describe("languageLabel", () => {
  it("returns the display name of a language", () => {
    expect(languageLabel("typescript")).toBe("TypeScript");
  });

  it("returns null for plain text", () => {
    expect(languageLabel("plaintext")).toBeNull();
  });
});

describe("TEXT_FILE_ACCEPT", () => {
  it("lists known extensions with a leading dot, comma-separated", () => {
    const extensions = TEXT_FILE_ACCEPT.split(",");

    expect(extensions).toContain(".md");
    expect(extensions).toContain(".txt");
    expect(extensions.every((e) => /^\.[a-z]+$/.test(e))).toBe(true);
  });
});

describe("textFormats", () => {
  it("groups the extensions of each language, plain text first", () => {
    const formats = textFormats();

    expect(formats[0]).toEqual({
      language: "plaintext",
      extensions: ["txt", "text", "log", "csv", "tsv"],
    });
    expect(formats).toContainEqual({
      language: "markdown",
      extensions: ["md", "markdown", "mdown"],
    });
  });

  it("lists every language once and every extension of the file picker", () => {
    const formats = textFormats();
    const extensions = formats.flatMap((f) => f.extensions.map((e) => `.${e}`));

    expect(new Set(formats.map((f) => f.language)).size).toBe(formats.length);
    expect(extensions.join(",")).toBe(TEXT_FILE_ACCEPT);
  });
});

describe("supportsFolding", () => {
  it.each<TextLanguage>(["json", "markdown", "typescript", "python", "xml", "yaml"])(
    "is true for %s",
    (language) => {
      expect(supportsFolding(language)).toBe(true);
    },
  );

  it.each<TextLanguage>(["plaintext", "bash", "diff", "ini", "csharp"])(
    "is false for %s, which has no fold information",
    (language) => {
      expect(supportsFolding(language)).toBe(false);
    },
  );
});

describe("isHtmlFileName", () => {
  it.each(["index.html", "page.htm", "doc.xhtml", "INDEX.HTML", "Page.Htm", "DOC.XHTML"])(
    "is true for %s",
    (name) => {
      expect(isHtmlFileName(name)).toBe(true);
    },
  );

  it.each([
    "logo.svg",
    "data.xml",
    "data.json",
    "notes.md",
    "Makefile",
    "",
    "html",
    "page.html.txt",
  ])("is false for %j", (name) => {
    expect(isHtmlFileName(name)).toBe(false);
  });
});
