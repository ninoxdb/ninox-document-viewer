import type {
  Annotation,
  DocumentModel,
  FormWidget,
  InkAnnotation,
  PageRef,
  PdfExportOptions,
  ShapeAnnotation,
  SourceFile,
} from "../../src/lib/model/types";

let counter = 0;
const nextId = (prefix: string) => `${prefix}-${++counter}`;

const baseAnnotation = {
  rect: [100, 100, 200, 150] as const,
  color: "#E44234",
  opacity: 1,
  author: "Test User",
  subject: "",
  contents: "",
  createdAt: "2026-01-01T10:00:00.000Z",
  modifiedAt: "2026-01-01T10:00:00.000Z",
  status: "none" as const,
  replies: [],
  locked: false,
};

/** A4 portrait page backed by the first page of `source`. */
export function makePage(overrides: Partial<PageRef> = {}): PageRef {
  return {
    id: nextId("page"),
    source: { kind: "pdf", sourceKey: "main", index: 0 },
    width: 595.28,
    height: 841.89,
    baseRotation: 0,
    rotation: 0,
    ...overrides,
  };
}

export function makeSquare(overrides: Partial<ShapeAnnotation> = {}): ShapeAnnotation {
  return {
    ...baseAnnotation,
    id: nextId("annot"),
    pageId: "page-1",
    type: "square",
    strokeWidth: 2,
    fillColor: null,
    dash: [],
    ...overrides,
  };
}

export function makeInk(overrides: Partial<InkAnnotation> = {}): InkAnnotation {
  return {
    ...baseAnnotation,
    id: nextId("annot"),
    pageId: "page-1",
    type: "ink",
    rect: [10, 10, 60, 60],
    strokes: [
      [
        { x: 10, y: 10 },
        { x: 30, y: 40 },
        { x: 60, y: 60 },
      ],
    ],
    strokeWidth: 3,
    ...overrides,
  };
}

/** Builds any annotation from a complete type-specific override. */
export function makeAnnotation<T extends Annotation>(overrides: Partial<T> & Pick<T, "type">): T {
  return { ...baseAnnotation, id: nextId("annot"), pageId: "page-1", ...overrides } as T;
}

export function makeWidget(overrides: Partial<FormWidget> = {}): FormWidget {
  return {
    id: nextId("widget"),
    pageId: "page-1",
    rect: [100, 700, 300, 720],
    name: nextId("field"),
    type: "text",
    options: [],
    exportValue: "Yes",
    multiSelect: false,
    multiline: false,
    editable: false,
    required: false,
    readOnly: false,
    maxLength: null,
    fontSize: 12,
    textColor: "#000000",
    backgroundColor: null,
    borderColor: "#000000",
    tooltip: "",
    ...overrides,
  };
}

export function makeModel(overrides: Partial<DocumentModel> = {}): DocumentModel {
  return {
    kind: "pdf",
    name: "test.pdf",
    pages: [makePage({ id: "page-1" })],
    annotations: [],
    fields: [],
    formValues: {},
    bookmarks: [],
    attachments: [],
    layerVisibility: {},
    ...overrides,
  };
}

export function makeSource(bytes: Uint8Array, overrides: Partial<SourceFile> = {}): SourceFile {
  return {
    key: "main",
    kind: "pdf",
    name: "test.pdf",
    mimeType: "application/pdf",
    bytes,
    importedIds: [],
    ...overrides,
  };
}

export function makeExportOptions(overrides: Partial<PdfExportOptions> = {}): PdfExportOptions {
  return {
    version: "1.7",
    pageIndices: [0],
    annotations: "include",
    flattenForms: false,
    protection: null,
    title: "Test document",
    author: "Test User",
    ...overrides,
  };
}
