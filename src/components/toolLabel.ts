import type { MessageKey } from "../lib/i18n";
import type { Annotation } from "../lib/model/types";
import type { Tool } from "../lib/tools";

/**
 * Message key of a tool's display name.
 *
 * @param tool - Any tool.
 * @returns e.g. `toolPen` or `toolField-text`.
 */
export function toolLabel(tool: Tool): MessageKey {
  return `tool${tool.charAt(0).toUpperCase()}${tool.slice(1)}` as MessageKey;
}

/**
 * Message key of an annotation's type name, shown on its comment card.
 *
 * @param a - Any annotation.
 * @returns e.g. `toolArrow` for a line with an arrow ending, `drawing` for ink.
 */
export function annotationLabel(a: Annotation): MessageKey {
  switch (a.type) {
    case "ink":
      return "drawing";
    case "line":
      return a.lineStart !== "None" || a.lineEnd !== "None" ? "toolArrow" : "toolLine";
    case "freetext":
      return a.callout !== undefined ? "toolCallout" : "toolFreetext";
    case "caret":
      return a.replaced ? "toolReplaceText" : "toolInsertText";
    case "stamp":
      if (a.isSignature) return "toolSignature";
      // Imported stamps with other subjects keep the generic label.
      if (a.subject === "Check" || a.subject === "Cross") return `tool${a.subject}`;
      return a.appearance.kind === "image" ? "toolImage" : "toolStamp";
    default:
      return toolLabel(a.type);
  }
}
