import { parsePdfDate } from "../model/pdfDate";
import type {
  Annotation,
  FieldValue,
  FormWidget,
  PageRef,
  Reply,
  ReviewStatus,
} from "../model/types";
import {
  ELEMENT_TYPES,
  readAnnotationElement,
  readReplyElement,
  readReviewState,
  type WarningSink,
} from "./readElement";

/** Result of reading an XFDF document. */
export interface XfdfImport {
  /** Annotations from `<annots>`, `<add>` and `<modify>`, with replies and review status attached. */
  annotations: Annotation[];
  /** Field values by fully qualified field name (`parent.child`). */
  formValues: Record<string, FieldValue>;
  /** Names listed in `<delete>` commands. */
  deletedIds: string[];
  /** Human-readable notes about skipped or repaired content. */
  warnings: string[];
}

/** Thrown when the input is not well-formed XML. */
export class XfdfParseError extends Error {
  /**
   * @param message - Description of the problem.
   */
  constructor(message: string) {
    super(message);
    this.name = "XfdfParseError";
  }
}

/** Elements that never become model annotations and are not worth a warning. */
const SILENT_ELEMENTS = new Set(["popup", "trn-custom-data"]);

interface StateEntry {
  parentId: string;
  status: ReviewStatus;
  date: string;
}

interface ReplyEntry {
  parentId: string;
  reply: Reply;
}

interface Collected {
  annotations: Map<string, Annotation>;
  replies: ReplyEntry[];
  states: StateEntry[];
  /** Reply id → id of the annotation it replies to, to resolve reply chains. */
  replyParents: Map<string, string>;
  /** Carets and strike-outs grouped with a parent (`replyType="group"`), see {@link collapseGroups}. */
  groups: { annotation: Annotation; parentId: string }[];
}

function parseDocument(xml: string): Document {
  if (typeof xml !== "string" || xml.trim() === "") {
    throw new XfdfParseError("XFDF input is empty.");
  }
  const document = new DOMParser().parseFromString(xml, "application/xml");
  const error = document.getElementsByTagName("parsererror")[0];
  if (error) {
    throw new XfdfParseError(`XFDF is not well-formed XML: ${error.textContent?.trim() ?? ""}`);
  }
  return document;
}

function resolvePageId(
  element: Element,
  pages: readonly PageRef[],
  warn: WarningSink,
): string | null {
  const raw = element.getAttribute("page");
  const index = raw === null || raw.trim() === "" ? NaN : Number(raw);
  if (!Number.isInteger(index) || index < 0 || index >= pages.length) {
    warn(
      `Skipped ${element.localName} annotation "${element.getAttribute("name") ?? ""}" on page ${raw ?? "(none)"}: the document has ${pages.length} page(s).`,
    );
    return null;
  }
  return pages[index].id;
}

function collectAnnotation(
  element: Element,
  pages: readonly PageRef[],
  collected: Collected,
  warn: WarningSink,
  fieldNames: ReadonlySet<string>,
): void {
  const name = element.localName;
  if (SILENT_ELEMENTS.has(name)) return;
  // The previous commercial viewer stores a copy of every form widget; one of a field the PDF has adds nothing.
  // shortcut: Legacy-viewer link copies (`<link>`) still warn and so block NinoxDocumentViewerMergeXfdf, match them to PDF links if that matters.
  if (name === "widget" && fieldNames.has(element.getAttribute("field") ?? "")) return;
  if (!ELEMENT_TYPES[name]) {
    warn(`Skipped unsupported annotation type "${name}" (${element.getAttribute("name") ?? ""}).`);
    return;
  }
  const parentId = element.getAttribute("inreplyto");
  if (name === "text" && parentId) {
    collectReplyOrState(element, parentId, collected, warn);
    return;
  }
  const pageId = resolvePageId(element, pages, warn);
  if (pageId === null) return;
  const annotation = readAnnotationElement(element, pageId, warn);
  if (!annotation) return;
  const replyType = element.getAttribute("replyType") ?? element.getAttribute("replytype");
  if (
    parentId &&
    replyType?.toLowerCase() === "group" &&
    (name === "caret" || name === "strikeout")
  ) {
    collected.groups.push({ annotation, parentId });
    return;
  }
  // Last one would win silently; a warning keeps hostXfdfImported() false so nothing is merged.
  if (collected.annotations.has(annotation.id))
    warn(`Duplicate annotation name "${annotation.id}".`);
  collected.annotations.set(annotation.id, annotation);
}

function collectReplyOrState(
  element: Element,
  parentId: string,
  collected: Collected,
  warn: WarningSink,
): void {
  if (element.hasAttribute("statemodel") || element.hasAttribute("state")) {
    const status = readReviewState(element);
    if (status === null) return;
    const date =
      parsePdfDate(element.getAttribute("date")) ??
      parsePdfDate(element.getAttribute("creationdate")) ??
      "";
    collected.states.push({ parentId, status, date });
    return;
  }
  const reply = readReplyElement(element, warn);
  collected.replies.push({ parentId, reply });
  collected.replyParents.set(reply.id, parentId);
}

/** Follows reply-to-reply chains up to the annotation that started the thread. */
function findRoot(id: string, collected: Collected): Annotation | undefined {
  const seen = new Set<string>();
  let current = id;
  while (!collected.annotations.has(current)) {
    const parent = collected.replyParents.get(current);
    if (parent === undefined || seen.has(current)) return undefined;
    seen.add(current);
    current = parent;
  }
  return collected.annotations.get(current);
}

/**
 * Collapses each replace mark (a caret and a strike-out grouped in either direction) into one
 * caret with `replaced` (AP3.5); the parent carries the comment. Other group members stay as they are.
 */
function collapseGroups(collected: Collected): void {
  for (const { annotation: child, parentId } of collected.groups) {
    const parent = collected.annotations.get(parentId);
    const members = parent ? [child, parent] : [];
    const caret = members.find((a) => a.type === "caret");
    const strike = members.find((a) => a.type === "strikeout");
    if (!parent || !caret || strike?.type !== "strikeout") {
      collected.annotations.set(child.id, child);
      continue;
    }
    const merged = {
      ...caret,
      contents: parent.contents,
      replaced: { quadPoints: strike.quadPoints },
    } as Annotation;
    collected.annotations = new Map(
      [...collected.annotations].map(([id, a]) => (id === parentId ? [caret.id, merged] : [id, a])),
    );
    // Replies and review states addressed to the strike-out parent belong to the caret now.
    if (parent !== caret) collected.replyParents.set(parentId, caret.id);
  }
}

function attachThreads(collected: Collected, warn: WarningSink): void {
  for (const { parentId, reply } of collected.replies) {
    const root = findRoot(parentId, collected);
    if (root) root.replies.push(reply);
    else warn(`Skipped reply "${reply.id}" to unknown annotation "${parentId}".`);
  }
  // The latest state wins; ties go to the one that comes last in the file.
  const ordered = [...collected.states].sort((a, b) => a.date.localeCompare(b.date));
  for (const { parentId, status } of ordered) {
    const root = findRoot(parentId, collected);
    if (root) root.status = status;
    else warn(`Skipped review state for unknown annotation "${parentId}".`);
  }
}

function readFieldValue(field: Element): FieldValue | null {
  const values = Array.from(field.children)
    .filter((child) => child.localName === "value")
    .map((value) => value.textContent ?? "");
  if (values.length === 0) return null;
  return values.length === 1 ? values[0] : values;
}

function collectFields(parent: Element, prefix: string, values: Record<string, FieldValue>): void {
  for (const field of Array.from(parent.children)) {
    if (field.localName !== "field") continue;
    const name = field.getAttribute("name") ?? "";
    const fullName = prefix && name ? `${prefix}.${name}` : prefix || name;
    const hasChildFields = Array.from(field.children).some((child) => child.localName === "field");
    // A leaf without <value> is an empty field (stored XFDF has empty list boxes this way).
    const value = readFieldValue(field) ?? (hasChildFields ? null : "");
    if (value !== null && fullName) values[fullName] = value;
    collectFields(field, fullName, values);
  }
}

function coerceFieldValue(value: FieldValue, widgets: readonly FormWidget[]): FieldValue {
  const type = widgets[0].type;
  const list = Array.isArray(value) ? value : [String(value)];
  switch (type) {
    case "checkbox":
      return list[0] !== undefined && list[0] !== "Off" && list[0] !== "";
    case "radio":
      return list[0] === "Off" ? "" : (list[0] ?? "");
    case "listbox":
      return Array.isArray(value) ? value : value === "" ? [] : [String(value)];
    default:
      return list[0] ?? "";
  }
}

function coerceFormValues(
  values: Record<string, FieldValue>,
  fields: readonly FormWidget[],
): Record<string, FieldValue> {
  const result: Record<string, FieldValue> = {};
  for (const [name, value] of Object.entries(values)) {
    const widgets = fields.filter((field) => field.name === name);
    // FD3: labels hold fixed text, not a value.
    if (widgets.some((w) => w.type === "label")) continue;
    result[name] = widgets.length > 0 ? coerceFieldValue(value, widgets) : value;
  }
  return result;
}

function collectDeletes(container: Element, deletedIds: string[]): void {
  for (const id of Array.from(container.children)) {
    const name = id.localName === "id" ? id.textContent?.trim() : undefined;
    if (name) deletedIds.push(name);
  }
}

/**
 * Reads an XFDF document as stored by the host, written by Acrobat or by {@link serializeXfdf}.
 *
 * Supports plain XFDF (`<annots>`, `<fields>`) and the XFDF command format
 * (`<add>`, `<modify>`, `<delete>`). Problems with single annotations are
 * reported in `warnings` and never abort the import.
 *
 * @param xml - XFDF document text.
 * @param pages - Pages of the open document; XFDF `page` attributes are 0-based indices into it.
 * @param fields - Optional form widgets. When given, values of known fields are converted
 *   to the model type (checkbox → boolean, radio `Off` → `""`, listbox → array);
 *   otherwise values stay as written (`string`, or `string[]` for several `<value>`s).
 *   A `<widget>` whose `field` names one of them is a copy and skipped without a warning.
 * @returns Annotations, form values, deleted names and warnings.
 * @throws {XfdfParseError} When `xml` is empty or not well-formed XML.
 * @example
 * const { annotations, warnings } = parseXfdf(text, model.pages, model.fields);
 */
export function parseXfdf(
  xml: string,
  pages: readonly PageRef[],
  fields?: readonly FormWidget[],
): XfdfImport {
  const document = parseDocument(xml);
  const warnings: string[] = [];
  const warn: WarningSink = (message) => warnings.push(message);
  const root = document.documentElement;
  if (root.localName !== "xfdf") warn(`Root element is <${root.localName}>, expected <xfdf>.`);

  const collected: Collected = {
    annotations: new Map(),
    replies: [],
    states: [],
    replyParents: new Map(),
    groups: [],
  };
  let formValues: Record<string, FieldValue> = {};
  const deletedIds: string[] = [];
  const fieldNames = new Set(fields?.map((field) => field.name));

  for (const section of Array.from(root.children)) {
    switch (section.localName) {
      case "annots":
      case "add":
      case "modify":
        for (const element of Array.from(section.children)) {
          collectAnnotation(element, pages, collected, warn, fieldNames);
        }
        break;
      case "delete":
        collectDeletes(section, deletedIds);
        break;
      case "fields":
        collectFields(section, "", formValues);
        break;
    }
  }
  collapseGroups(collected);
  attachThreads(collected, warn);
  if (fields) formValues = coerceFormValues(formValues, fields);
  return { annotations: [...collected.annotations.values()], formValues, deletedIds, warnings };
}
