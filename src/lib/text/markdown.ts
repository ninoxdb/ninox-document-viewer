import MarkdownIt from "markdown-it";
import type { Token } from "markdown-it";
import { highlightCode } from "./highlight";
import { escapeHtml } from "./html";
import { codeFenceLanguage } from "./languages";

const markdown = new MarkdownIt({
  // Raw HTML in a file is shown as text, never injected into the host page.
  html: false,
  linkify: true,
  highlight: (code, info) => highlightCode(code, codeFenceLanguage(info)),
});

// Links open in a new tab so following one never navigates the host app away.
markdown.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
  const token = tokens[idx];
  if (!String(token.attrGet("href")).startsWith("#")) {
    token.attrSet("target", "_blank");
    token.attrSet("rel", "noopener noreferrer");
  }
  return self.renderToken(tokens, idx, options);
};

// Remote images would be fetched as soon as the file is previewed and tell the image's server who
// opened it; they become links instead. Embedded data: images are shown.
markdown.renderer.rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const src = String(token.attrGet("src") ?? "");
  const alt = String(self.renderInlineAsText(token.children ?? [], options, env));
  if (src.startsWith("data:")) {
    token.attrSet("alt", alt);
    return self.renderToken(tokens, idx, options);
  }
  const href = escapeHtml(src);
  return `<a href="${href}" target="_blank" rel="noopener noreferrer">${escapeHtml(alt || src)}</a>`;
};

// Block elements carry the line they start at, so the split view can line up source and preview.
markdown.core.ruler.push("source_lines", (state) => {
  if (!(state.env as RenderMarkdownOptions).sourceLines) return;
  for (const token of state.tokens) {
    if (token.map && token.block && token.nesting >= 0 && token.type !== "inline") {
      token.attrSet("data-source-line", String(token.map[0]));
    }
  }
});

// Each top-level heading opens a <section> that runs until the next heading of the same or a higher
// level, so a section can be collapsed together with its subsections.
markdown.core.ruler.push("sections", (state) => {
  if (!(state.env as RenderMarkdownOptions).foldable) return;
  const tokens: Token[] = [];
  const openLevels: number[] = [];
  let index = 0;
  const close = () => {
    tokens.push(new state.Token("section_close", "section", -1));
    openLevels.pop();
  };
  for (const token of state.tokens) {
    if (token.type === "heading_open" && token.level === 0) {
      const level = Number(token.tag.slice(1));
      while (openLevels.length > 0 && openLevels[openLevels.length - 1] >= level) close();
      const section = new state.Token("section_open", "section", 1);
      section.meta = { section: index };
      token.meta = { section: index };
      tokens.push(section);
      openLevels.push(level);
      index++;
    }
    tokens.push(token);
  }
  while (openLevels.length > 0) close();
  state.tokens = tokens;
});

function sectionIndex(token: Token): number | null {
  const meta = token.meta as { section?: number } | null;
  return meta?.section ?? null;
}

markdown.renderer.rules.section_open = (tokens, idx, _options, env) => {
  const index = sectionIndex(tokens[idx]);
  const collapsed = (env as RenderMarkdownOptions).collapsed?.has(index ?? -1);
  return `<section class="nxdv-md-section" data-section="${index}"${collapsed ? " data-collapsed" : ""}>\n`;
};

markdown.renderer.rules.section_close = () => "</section>\n";

// The fold button sits next to the heading, not inside it, so it does not become part of the
// heading's accessible name.
markdown.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
  const html = self.renderToken(tokens, idx, options);
  const index = sectionIndex(tokens[idx]);
  if (index === null) return html;
  const expanded = !(env as RenderMarkdownOptions).collapsed?.has(index);
  const label = String(self.renderInlineAsText(tokens[idx + 1]?.children ?? [], options, env));
  return (
    `<div class="nxdv-md-heading"><button type="button" class="nxdv-fold" data-section="${index}" ` +
    `aria-expanded="${expanded}" aria-label="${escapeHtml(label)}"></button>${html}`
  );
};

markdown.renderer.rules.heading_close = (tokens, idx, options, _env, self) => {
  const html = self.renderToken(tokens, idx, options);
  const opening = tokens.findLastIndex((t, i) => i < idx && t.type === "heading_open");
  return sectionIndex(tokens[opening]) === null ? html : html.replace(/\n?$/, "</div>\n");
};

/** Options of {@link renderMarkdown}. */
export interface RenderMarkdownOptions {
  /** Add `data-source-line` (zero-based line where the block starts) to block elements. */
  sourceLines?: boolean;
  /**
   * Wrap every top-level heading and its content in `<section data-section="n">`, and put a fold
   * button (`button.nxdv-fold[data-section="n"]`, `aria-expanded`) next to the heading.
   */
  foldable?: boolean;
  /** Indices of sections rendered collapsed (`data-collapsed`); only with `foldable`. */
  collapsed?: ReadonlySet<number>;
}

/**
 * Renders Markdown (CommonMark plus tables, strikethrough and bare URLs) as HTML. Raw HTML is
 * escaped, `javascript:` and similar links are dropped, code blocks are syntax-highlighted and
 * remote images are replaced by links.
 *
 * @param source - Markdown text.
 * @param options - Rendering options.
 * @returns HTML that is safe to insert into the page.
 * @example
 * ```ts
 * renderMarkdown("# Title"); // "<h1>Title</h1>\n"
 * ```
 */
export function renderMarkdown(source: string, options: RenderMarkdownOptions = {}): string {
  // markdown-it hands `env` to the rules; copy it so the caller's object stays untouched.
  return markdown.render(source, { ...options });
}
