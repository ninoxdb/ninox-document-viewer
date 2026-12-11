import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  bracketMatching,
  codeFolding,
  foldAll,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  LanguageDescription,
  LanguageSupport,
  StreamLanguage,
  syntaxHighlighting,
  unfoldAll,
  type StreamParser,
} from "@codemirror/language";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { codeFenceLanguage, type TextLanguage } from "./languages";

type CodeLanguage = Exclude<TextLanguage, "plaintext" | "markdown">;

const legacy = (parser: StreamParser<unknown>) =>
  new LanguageSupport(StreamLanguage.define(parser));

// One dynamic import per language, so a file only downloads the grammar it needs.
const LOADERS: Record<CodeLanguage, () => Promise<LanguageSupport>> = {
  bash: () => import("@codemirror/legacy-modes/mode/shell").then((m) => legacy(m.shell)),
  csharp: () => import("@codemirror/legacy-modes/mode/clike").then((m) => legacy(m.csharp)),
  css: () => import("@codemirror/lang-css").then((m) => m.css()),
  diff: () => import("@codemirror/legacy-modes/mode/diff").then((m) => legacy(m.diff)),
  go: () => import("@codemirror/lang-go").then((m) => m.go()),
  ini: () => import("@codemirror/legacy-modes/mode/properties").then((m) => legacy(m.properties)),
  java: () => import("@codemirror/lang-java").then((m) => m.java()),
  javascript: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx: true })),
  json: () => import("@codemirror/lang-json").then((m) => m.json()),
  php: () => import("@codemirror/lang-php").then((m) => m.php()),
  python: () => import("@codemirror/lang-python").then((m) => m.python()),
  rust: () => import("@codemirror/lang-rust").then((m) => m.rust()),
  sql: () => import("@codemirror/lang-sql").then((m) => m.sql()),
  typescript: () =>
    import("@codemirror/lang-javascript").then((m) =>
      m.javascript({ jsx: true, typescript: true }),
    ),
  xml: () => import("@codemirror/lang-xml").then((m) => m.xml()),
  yaml: () => import("@codemirror/lang-yaml").then((m) => m.yaml()),
};

/** Grammars for fenced code blocks inside Markdown, loaded when a fence uses them. */
const FENCE_LANGUAGES = Object.fromEntries(
  Object.entries(LOADERS).map(([name, load]) => [name, LanguageDescription.of({ name, load })]),
) as Record<CodeLanguage, LanguageDescription>;

/** Downloads the grammar of `language` (also used by the merge view, DV1). */
export async function loadLanguage(language: TextLanguage): Promise<Extension> {
  if (language === "plaintext") return [];
  if (language !== "markdown") return LOADERS[language]();
  const { markdown, markdownLanguage } = await import("@codemirror/lang-markdown");
  return markdown({
    base: markdownLanguage,
    codeLanguages: (info) => {
      const fence = codeFenceLanguage(info);
      return fence === "plaintext" || fence === "markdown" ? null : FENCE_LANGUAGES[fence];
    },
  });
}

// Colours come from the viewer's CSS variables, so light and dark themes need no second style.
export const highlightStyle = HighlightStyle.define([
  { tag: [tags.comment, tags.quote], color: "var(--ndv-code-comment)" },
  {
    tag: [tags.keyword, tags.operatorKeyword, tags.controlKeyword, tags.modifier],
    color: "var(--ndv-code-keyword)",
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: "var(--ndv-code-string)" },
  {
    tag: [tags.number, tags.bool, tags.null, tags.atom, tags.propertyName, tags.attributeName],
    color: "var(--ndv-code-number)",
  },
  // One entry per tag: a later entry for the same tag replaces an earlier one.
  { tag: tags.heading, color: "var(--ndv-code-title)", fontWeight: "700" },
  {
    tag: [tags.function(tags.variableName), tags.className, tags.labelName],
    color: "var(--ndv-code-title)",
  },
  {
    tag: [tags.typeName, tags.standard(tags.variableName), tags.self, tags.namespace],
    color: "var(--ndv-code-type)",
  },
  { tag: [tags.tagName, tags.list, tags.angleBracket], color: "var(--ndv-code-tag)" },
  {
    tag: [tags.processingInstruction, tags.meta, tags.contentSeparator],
    color: "var(--ndv-code-comment)",
  },
  { tag: [tags.link, tags.url], color: "var(--ndv-code-string)", textDecoration: "underline" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  {
    tag: tags.inserted,
    color: "var(--ndv-code-tag)",
    backgroundColor: "var(--ndv-code-added-bg)",
  },
  {
    tag: [tags.deleted, tags.invalid],
    color: "var(--ndv-code-deleted)",
    backgroundColor: "var(--ndv-code-deleted-bg)",
  },
]);

export const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--ndv-text)", backgroundColor: "var(--ndv-bg)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: '"Noto Sans Mono", ui-monospace, monospace',
    lineHeight: "1.5",
  },
  // The bottom padding keeps the last line clear of the floating status bar.
  ".cm-content": { padding: "12px 0 64px", caretColor: "var(--ndv-text)" },
  ".cm-line": { padding: "0 20px 0 8px" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--ndv-text)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
    { backgroundColor: "color-mix(in srgb, var(--ndv-accent) 30%, transparent)" },
  ".cm-gutters": {
    backgroundColor: "var(--ndv-surface)",
    color: "var(--ndv-muted)",
    borderRight: "1px solid var(--ndv-border)",
  },
  ".cm-activeLineGutter": { backgroundColor: "var(--ndv-surface-2)", color: "var(--ndv-text)" },
  ".cm-foldGutter .cm-gutterElement": { cursor: "pointer", padding: "0 4px" },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--ndv-surface-2)",
    border: "1px solid var(--ndv-border)",
    color: "var(--ndv-muted)",
    padding: "0 4px",
  },
  ".cm-matchingBracket": {
    backgroundColor: "var(--ndv-accent-soft)",
    outline: "1px solid var(--ndv-border)",
  },
});

/** Options of {@link createTextEditor}. */
export interface TextEditorOptions {
  /** Initial text. */
  text: string;
  /** Grammar for highlighting and folding. */
  language: TextLanguage;
  /** Show the line number gutter. */
  lineNumbers: boolean;
  /** The text cannot be changed. */
  readOnly?: boolean;
  /** Accessible name of the editing area. */
  label: string;
  /** Translations of CodeMirror's UI phrases ("Fold line", "folded code", …). */
  phrases: Record<string, string>;
  /** Called with the full text after every change. */
  onChange(text: string): void;
}

/** A mounted text editor. */
export interface TextEditor {
  /** The element that scrolls the text. */
  readonly scrollElement: HTMLElement;
  /** Shows or hides the line number gutter. */
  setLineNumbers(show: boolean): void;
  /** Allows or prevents changes (compare makes the current text read-only). */
  setReadOnly(readOnly: boolean): void;
  /** Folds every foldable region. */
  foldAll(): void;
  /** Unfolds everything. */
  unfoldAll(): void;
  /**
   * Scroll offset at which a line sits at the top of {@link scrollElement}.
   *
   * @param line - Zero-based line number.
   * @returns The offset, or null when the line does not exist.
   */
  lineTop(line: number): number | null;
  /** Re-measures after outside layout changes such as a new font size. */
  measure(): void;
  /** Removes the editor. */
  destroy(): void;
}

/**
 * Mounts a CodeMirror editor with syntax highlighting, folding and optional line numbers. The
 * grammar is downloaded first, so the promise resolves once the editor is usable.
 *
 * @param parent - Element the editor fills.
 * @param options - Content, language and callbacks.
 * @returns The mounted editor.
 */
export async function createTextEditor(
  parent: HTMLElement,
  options: TextEditorOptions,
): Promise<TextEditor> {
  const language = await loadLanguage(options.language);
  const gutter = new Compartment();
  const editing = new Compartment();
  const lock = (readOnly?: boolean) =>
    readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [];
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.text,
      extensions: [
        gutter.of(options.lineNumbers ? lineNumbers() : []),
        foldGutter(),
        codeFolding(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        EditorView.lineWrapping,
        editing.of(lock(options.readOnly)),
        // Tab is left to the browser so keyboard users can leave the editor (no focus trap).
        keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap]),
        language,
        syntaxHighlighting(highlightStyle),
        theme,
        EditorState.phrases.of(options.phrases),
        // An explicit tabindex lets checkers such as axe see focusable content in the scroller.
        EditorView.contentAttributes.of({ "aria-label": options.label, tabindex: "0" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) options.onChange(update.state.doc.toString());
        }),
      ],
    }),
  });
  return {
    scrollElement: view.scrollDOM,
    setLineNumbers(show) {
      view.dispatch({ effects: gutter.reconfigure(show ? lineNumbers() : []) });
    },
    setReadOnly(readOnly) {
      view.dispatch({ effects: editing.reconfigure(lock(readOnly)) });
    },
    foldAll() {
      foldAll(view);
    },
    unfoldAll() {
      unfoldAll(view);
    },
    lineTop(line) {
      const { doc } = view.state;
      if (line < 0 || line >= doc.lines) return null;
      const block = view.lineBlockAt(doc.line(line + 1).from);
      const scroller = view.scrollDOM;
      return (
        block.top + view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop
      );
    },
    measure() {
      view.requestMeasure();
    },
    destroy() {
      view.destroy();
    },
  };
}
