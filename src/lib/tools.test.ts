import { describe, expect, it } from "vitest";
import {
  DEFAULT_TOOL_STYLES,
  restoredTool,
  fieldTypeOf,
  isDragTool,
  isFieldTool,
  isInkTool,
  isTextMarkupTool,
  STYLED_TOOLS,
  type FieldTool,
  type Tool,
} from "./tools";
import type { FieldType } from "./model/types";

const nonFieldTools: Tool[] = ["select", "pan", "eraser", "pen", "stamp", "signature", "image"];

describe("DEFAULT_TOOL_STYLES", () => {
  it("defines a style for every styled tool", () => {
    expect(Object.keys(DEFAULT_TOOL_STYLES).sort()).toEqual([...STYLED_TOOLS].sort());
  });

  it("gives every default a valid colour and opacity", () => {
    for (const style of Object.values(DEFAULT_TOOL_STYLES)) {
      expect(style.color).toMatch(/^#[0-9A-F]{6}$/);
      expect(style.opacity).toBeGreaterThan(0);
      expect(style.opacity).toBeLessThanOrEqual(1);
    }
  });
});

describe("isFieldTool", () => {
  it.each<FieldTool>(["field-text", "field-checkbox", "field-signature"])(
    "returns true for %s",
    (tool) => {
      expect(isFieldTool(tool)).toBe(true);
    },
  );

  it.each(nonFieldTools)("returns false for %s", (tool) => {
    expect(isFieldTool(tool)).toBe(false);
  });
});

describe("fieldTypeOf", () => {
  it.each<FieldType>(["text", "checkbox", "radio", "listbox", "combobox", "signature"])(
    "returns the field type %s for its field tool",
    (type) => {
      expect(fieldTypeOf(`field-${type}`)).toBe(type);
    },
  );
});

describe("isTextMarkupTool", () => {
  it.each<Tool>(["highlight", "underline", "strikeout", "squiggly"])(
    "returns true for %s",
    (tool) => {
      expect(isTextMarkupTool(tool)).toBe(true);
    },
  );

  it.each<Tool>(["select", "highlighter", "pen", "field-text"])("returns false for %s", (tool) => {
    expect(isTextMarkupTool(tool)).toBe(false);
  });
});

describe("isInkTool", () => {
  it.each<Tool>(["pen", "marker", "highlighter"])("returns true for %s", (tool) => {
    expect(isInkTool(tool)).toBe(true);
  });

  it.each<Tool>(["highlight", "line", "eraser"])("returns false for %s", (tool) => {
    expect(isInkTool(tool)).toBe(false);
  });
});

describe("isDragTool", () => {
  it.each<Tool>(["line", "arrow", "square", "circle", "freetext"])(
    "returns true for %s",
    (tool) => {
      expect(isDragTool(tool)).toBe(true);
    },
  );

  it.each<Tool>(["polygon", "polyline", "note", "select"])("returns false for %s", (tool) => {
    expect(isDragTool(tool)).toBe(false);
  });
});

describe("restoredTool", () => {
  it("keeps a tool the stored tab offers", () => {
    expect(restoredTool("square", "draw", false)).toBe("square");
  });

  it("falls back to select for a tool the tab does not offer", () => {
    expect(restoredTool("square", "annotate", false)).toBe("select");
  });

  it.each(["stamp", "signature", "image"] as const)(
    "falls back to select for %s, which needs a dialog or file first",
    (tool) => {
      expect(restoredTool(tool, "insert", false)).toBe("select");
    },
  );

  it("starts read-only viewers with select", () => {
    expect(restoredTool("pan", "view", true)).toBe("select");
  });
});
