import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { escapeHtml } from "./html";
import type { TextLanguage } from "./languages";

/**
 * Longest text that is highlighted. The editor re-highlights on every keystroke, and beyond this
 * size that becomes noticeably slow.
 */
export const MAX_HIGHLIGHT_LENGTH = 200_000;

// A private instance, so a host page that also uses highlight.js keeps its own configuration.
const highlighter = hljs.newInstance();
const grammars = {
  bash,
  csharp,
  css,
  diff,
  go,
  ini,
  java,
  javascript,
  json,
  markdown,
  php,
  python,
  rust,
  sql,
  typescript,
  xml,
  yaml,
} satisfies Record<Exclude<TextLanguage, "plaintext">, unknown>;
for (const [name, grammar] of Object.entries(grammars)) highlighter.registerLanguage(name, grammar);

/**
 * Highlights source code as HTML. Tokens are `<span>`s with highlight.js classes (`hljs-keyword`,
 * `hljs-string`, …); all other text is escaped.
 *
 * @param code - Source text.
 * @param language - Its language; `plaintext` is only escaped.
 * @returns HTML for the inside of a `<code>` element. Text longer than
 *   {@link MAX_HIGHLIGHT_LENGTH} is only escaped.
 * @example
 * ```ts
 * highlightCode("const a = 1;", "typescript");
 * // '<span class="hljs-keyword">const</span> a = <span class="hljs-number">1</span>;'
 * ```
 */
export function highlightCode(code: string, language: TextLanguage): string {
  if (language === "plaintext" || code.length > MAX_HIGHLIGHT_LENGTH) return escapeHtml(code);
  return highlighter.highlight(code, { language, ignoreIllegals: true }).value;
}
