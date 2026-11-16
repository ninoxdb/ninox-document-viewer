/** Syntax-highlighting languages of the text viewer, named as in highlight.js. */
export type TextLanguage =
  | "plaintext"
  | "bash"
  | "csharp"
  | "css"
  | "diff"
  | "go"
  | "ini"
  | "java"
  | "javascript"
  | "json"
  | "markdown"
  | "php"
  | "python"
  | "rust"
  | "sql"
  | "typescript"
  | "xml"
  | "yaml";

const LANGUAGE_BY_EXTENSION: Readonly<Record<string, TextLanguage>> = {
  txt: "plaintext",
  text: "plaintext",
  log: "plaintext",
  csv: "plaintext",
  tsv: "plaintext",
  md: "markdown",
  markdown: "markdown",
  mdown: "markdown",
  json: "json",
  jsonc: "json",
  geojson: "json",
  xml: "xml",
  html: "xml",
  htm: "xml",
  xhtml: "xml",
  svg: "xml",
  xsd: "xml",
  xsl: "xml",
  xslt: "xml",
  yaml: "yaml",
  yml: "yaml",
  ini: "ini",
  cfg: "ini",
  conf: "ini",
  toml: "ini",
  properties: "ini",
  env: "ini",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescript",
  css: "css",
  scss: "css",
  less: "css",
  py: "python",
  java: "java",
  cs: "csharp",
  go: "go",
  rs: "rust",
  php: "php",
  sql: "sql",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  diff: "diff",
  patch: "diff",
};

const LANGUAGE_LABELS: Readonly<Record<Exclude<TextLanguage, "plaintext">, string>> = {
  bash: "Shell",
  csharp: "C#",
  css: "CSS",
  diff: "Diff",
  go: "Go",
  ini: "INI / config",
  java: "Java",
  javascript: "JavaScript",
  json: "JSON",
  markdown: "Markdown",
  php: "PHP",
  python: "Python",
  rust: "Rust",
  sql: "SQL",
  typescript: "TypeScript",
  xml: "XML / HTML",
  yaml: "YAML",
};

/** Languages whose editor grammar knows foldable regions (objects, blocks, heading sections, …). */
const FOLDABLE_LANGUAGES: ReadonlySet<TextLanguage> = new Set<TextLanguage>([
  "css",
  "go",
  "java",
  "javascript",
  "json",
  "markdown",
  "php",
  "python",
  "rust",
  "sql",
  "typescript",
  "xml",
  "yaml",
]);

/** Names used after code fences that are neither a language name nor a file extension. */
const FENCE_ALIASES: Readonly<Record<string, TextLanguage>> = {
  shell: "bash",
  console: "bash",
  "c#": "csharp",
  golang: "go",
  text: "plaintext",
};

/** Own-property lookup, so names like `constructor` don't resolve to `Object.prototype` members. */
function lookup<T>(table: Readonly<Record<string, T>>, key: string): T | null {
  return Object.hasOwn(table, key) ? table[key] : null;
}

/** `accept` list for file pickers covering every extension the text viewer knows. */
export const TEXT_FILE_ACCEPT = Object.keys(LANGUAGE_BY_EXTENSION)
  .map((extension) => `.${extension}`)
  .join(",");

/** A text format the viewer opens: a language and the file extensions mapped to it. */
export interface TextFormat {
  language: TextLanguage;
  /** Extensions without the dot. */
  extensions: string[];
}

/**
 * Lists the text formats for showing users what they can open.
 *
 * @returns One entry per language with its extensions, in the order of the extension table
 *   (plain text first).
 */
export function textFormats(): TextFormat[] {
  const byLanguage = new Map<TextLanguage, string[]>();
  for (const [extension, language] of Object.entries(LANGUAGE_BY_EXTENSION)) {
    byLanguage.set(language, [...(byLanguage.get(language) ?? []), extension]);
  }
  return Array.from(byLanguage, ([language, extensions]) => ({ language, extensions }));
}

/**
 * Finds the highlighting language for a file by its extension.
 *
 * @param name - File name, e.g. `notes.md` or `.env`.
 * @returns The language, or null when the extension is not a known text format.
 * @example
 * ```ts
 * textLanguageFor("README.md"); // "markdown"
 * textLanguageFor("photo.jpg"); // null
 * ```
 */
export function textLanguageFor(name: string): TextLanguage | null {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;
  return lookup(LANGUAGE_BY_EXTENSION, name.slice(dot + 1).toLowerCase());
}

/**
 * Finds the highlighting language for a Markdown code fence such as ` ```ts `.
 *
 * @param info - The fence's info string; only its first word counts.
 * @returns The language; `plaintext` when it is empty or unknown.
 */
export function codeFenceLanguage(info: string): TextLanguage {
  const word = info.trim().split(/\s+/)[0].toLowerCase();
  if (Object.hasOwn(LANGUAGE_LABELS, word)) return word as TextLanguage;
  return lookup(FENCE_ALIASES, word) ?? lookup(LANGUAGE_BY_EXTENSION, word) ?? "plaintext";
}

/**
 * Display name of a language.
 *
 * @param language - The language.
 * @returns e.g. `TypeScript`; null for `plaintext`, whose name the UI translates.
 */
export function languageLabel(language: TextLanguage): string | null {
  return language === "plaintext" ? null : LANGUAGE_LABELS[language];
}

/**
 * Whether the editor can fold regions of a language, so "collapse all" and "expand all" apply.
 *
 * @param language - The language.
 * @returns `false` for plain text and for languages highlighted without a syntax tree.
 */
export function supportsFolding(language: TextLanguage): boolean {
  return FOLDABLE_LANGUAGES.has(language);
}

/**
 * Whether a file is an HTML page that gets the sandboxed preview. SVG and XML do not.
 *
 * @param name - File name.
 * @returns True for `.html`, `.htm`, `.xhtml` in any case.
 * @example
 * isHtmlFileName("INDEX.HTML"); // true
 */
export function isHtmlFileName(name: string): boolean {
  return /\.(html?|xhtml)$/i.test(name);
}
