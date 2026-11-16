import { syntaxHighlighting } from "@codemirror/language";
import { MergeView } from "@codemirror/merge";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { highlightStyle, loadLanguage, theme } from "./editor.browser";
import type { TextLanguage } from "./languages";

/** Options of {@link createTextMerge}. */
export interface TextMergeOptions {
  /** Text of the compared version, shown left. */
  version: string;
  /** Current text including unsaved changes, shown right. */
  current: string;
  /** Grammar for highlighting. */
  language: TextLanguage;
  /** Show the line number gutter. */
  lineNumbers: boolean;
}

/** A mounted merge view. */
export interface TextMerge {
  /** Number of changed blocks. */
  readonly changes: number;
  /** Sets the accessible names of the left and right editor (the pane labels). */
  setLabels(version: string, current: string): void;
  /** Removes the merge view. */
  destroy(): void;
}

/** Line endings and one trailing newline are no change (LT21, C1). */
const mergeText = (text: string) => text.replace(/\r\n?/g, "\n").replace(/\n$/, "");

/**
 * Mounts a side-by-side merge view of two read-only copies (DV1): removed lines marked left, added
 * lines right, aligned and scrolled together. Nothing typed reaches the texts it was built from.
 *
 * @param parent - Element the merge view is appended to.
 * @param options - Texts and display settings.
 * @returns The mounted merge view.
 */
export async function createTextMerge(
  parent: HTMLElement,
  options: TextMergeOptions,
): Promise<TextMerge> {
  const language = await loadLanguage(options.language);
  const label = new Compartment();
  const named = (name: string) =>
    EditorView.contentAttributes.of({ "aria-label": name, tabindex: "0" });
  const side = (text: string) => ({
    doc: mergeText(text),
    extensions: [
      options.lineNumbers ? lineNumbers() : [],
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      EditorView.lineWrapping,
      language,
      syntaxHighlighting(highlightStyle),
      theme,
      label.of(named("")),
    ],
  });
  const view = new MergeView({
    a: side(options.version),
    b: side(options.current),
    parent,
    gutter: false,
    // shortcut: after 1 s the diff falls back to a coarser result (larger blocks), upgrade to a diff in a worker if exact diffs of huge, very different files are needed.
    diffConfig: { scanLimit: 500, timeout: 1000 },
  });
  return {
    changes: view.chunks.length,
    setLabels(version, current) {
      view.a.dispatch({ effects: label.reconfigure(named(version)) });
      view.b.dispatch({ effects: label.reconfigure(named(current)) });
    },
    destroy() {
      view.destroy();
    },
  };
}
