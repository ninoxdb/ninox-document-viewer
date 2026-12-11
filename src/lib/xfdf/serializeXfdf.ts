import { leaderPoints, outerRect } from "../annotations/ops";
import { quadPointsBounds } from "../geometry";
import { formatPdfDate } from "../model/pdfDate";
import type {
  Annotation,
  DocumentModel,
  FieldValue,
  FormWidget,
  Reply,
  StampAnnotation,
} from "../model/types";
import { diffAnnotation, diffReply, NDV_DATA_KEY } from "./ndvData";
import { iconFromStampLabel, PREVIEW_KEY, readBaseAnnotation, readBaseReply } from "./readElement";
import {
  formatDefaultAppearance,
  formatDefaultStyle,
  formatNumber,
  formatPointList,
} from "./values";

const XFDF_NAMESPACE = "http://ns.adobe.com/xfdf/";

interface XmlNode {
  name: string;
  attributes: [string, string][];
  children: (XmlNode | string)[];
}

function node(
  name: string,
  attributes: [string, string | null | undefined][] = [],
  children: (XmlNode | string)[] = [],
): XmlNode {
  const present = attributes.filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return { name, attributes: present, children };
}

/** Removes characters XML 1.0 cannot represent, including lone surrogates. */
const INVALID_XML_CHARS = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu;

function escapeText(value: string): string {
  return value
    .replace(INVALID_XML_CHARS, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r/g, "&#13;");
}

function escapeAttribute(value: string): string {
  // Literal tabs and newlines in attributes are normalized to spaces by XML parsers.
  return escapeText(value).replace(/"/g, "&quot;").replace(/\t/g, "&#9;").replace(/\n/g, "&#10;");
}

function writeXml(element: XmlNode): string {
  const attributes = element.attributes
    .map(([key, value]) => ` ${key}="${escapeAttribute(value)}"`)
    .join("");
  if (element.children.length === 0) return `<${element.name}${attributes} />`;
  const children = element.children
    .map((child) => (typeof child === "string" ? escapeText(child) : writeXml(child)))
    .join("");
  return `<${element.name}${attributes}>${children}</${element.name}>`;
}

const ELEMENT_NAMES: Record<Annotation["type"], string> = {
  highlight: "highlight",
  underline: "underline",
  strikeout: "strikeout",
  squiggly: "squiggly",
  ink: "ink",
  line: "line",
  square: "square",
  circle: "circle",
  polygon: "polygon",
  polyline: "polyline",
  freetext: "freetext",
  note: "text",
  stamp: "stamp",
  caret: "caret",
};

function optionalDate(iso: string): string | null {
  return formatPdfDate(iso) || null;
}

function dashAttributes(dash: readonly number[]): [string, string | null][] {
  return dash.length > 0
    ? [
        ["style", "dash"],
        ["dashes", dash.map(formatNumber).join(",")],
      ]
    : [];
}

function contentsChild(contents: string): XmlNode[] {
  return contents ? [node("contents", [], [contents])] : [];
}

/** Clockwise model rotation to the counter-clockwise XFDF/PDF convention. */
function xfdfRotation(stamp: StampAnnotation): string | null {
  const rotation = (((360 - stamp.rotation) % 360) + 360) % 360;
  return rotation === 0 ? null : formatNumber(rotation);
}

function typeSpecific(annotation: Annotation): {
  attributes: [string, string | null][];
  children: XmlNode[];
} {
  switch (annotation.type) {
    case "highlight":
    case "underline":
    case "strikeout":
    case "squiggly":
      return {
        attributes: [["coords", annotation.quadPoints.map(formatNumber).join(",")]],
        children: contentsChild(annotation.contents),
      };
    case "ink":
      return {
        attributes: [["width", formatNumber(annotation.strokeWidth)]],
        children: [
          ...contentsChild(annotation.contents),
          node(
            "inklist",
            [],
            annotation.strokes.map((stroke) => node("gesture", [], [formatPointList(stroke)])),
          ),
        ],
      };
    case "line":
      return {
        attributes: [
          ["start", formatPointList([annotation.start])],
          ["end", formatPointList([annotation.end])],
          ["head", annotation.lineStart],
          ["tail", annotation.lineEnd],
          ["width", formatNumber(annotation.strokeWidth)],
          ["interior-color", annotation.fillColor],
          ...dashAttributes(annotation.dash),
        ],
        children: contentsChild(annotation.contents),
      };
    case "square":
    case "circle":
      return {
        attributes: [
          ["width", formatNumber(annotation.strokeWidth)],
          ["interior-color", annotation.fillColor],
          ...dashAttributes(annotation.dash),
        ],
        children: contentsChild(annotation.contents),
      };
    case "polygon":
    case "polyline":
      return {
        attributes: [
          ["width", formatNumber(annotation.strokeWidth)],
          ["interior-color", annotation.fillColor],
          ...dashAttributes(annotation.dash),
        ],
        children: [
          ...contentsChild(annotation.contents),
          node("vertices", [], [formatPointList(annotation.vertices)]),
        ],
      };
    case "freetext": {
      const { callout } = annotation;
      return {
        attributes: [
          ["width", formatNumber(annotation.borderWidth)],
          ["interior-color", annotation.fillColor],
          ["TextColor", annotation.textColor],
          ["FontSize", formatNumber(annotation.font.size)],
          ...(callout
            ? ([
                ["intent", "FreeTextCallout"],
                [
                  "callout",
                  leaderPoints(callout)
                    .flatMap((p) => [p.x, p.y])
                    .map(formatNumber)
                    .join(","),
                ],
                ["head", callout.lineEnd],
                ["fringe", callout.rd.map(formatNumber).join(",")],
              ] as [string, string][])
            : []),
        ],
        children: [
          ...contentsChild(annotation.text),
          node(
            "defaultappearance",
            [],
            [formatDefaultAppearance(annotation.font, annotation.textColor)],
          ),
          node(
            "defaultstyle",
            [],
            [formatDefaultStyle(annotation.font, annotation.align, annotation.textColor)],
          ),
        ],
      };
    }
    case "caret":
      return {
        attributes: [
          ["symbol", annotation.symbol],
          ["fringe", annotation.rd.map(formatNumber).join(",")],
        ],
        children: contentsChild(annotation.contents),
      };
    case "note":
      return {
        attributes: [["icon", annotation.icon]],
        children: contentsChild(annotation.contents),
      };
    case "stamp": {
      const { appearance } = annotation;
      const icon = appearance.kind === "text" ? iconFromStampLabel(appearance.label) : null;
      return {
        attributes: [
          ["icon", icon],
          ["rotation", xfdfRotation(annotation)],
        ],
        children: [
          ...contentsChild(annotation.contents),
          ...(appearance.kind === "image" ? [node("imagedata", [], [appearance.dataUrl])] : []),
        ],
      };
    }
  }
}

function commonAttributes(
  annotation: Pick<Annotation, "id" | "rect" | "color" | "author" | "subject">,
  pageIndex: number,
  flags: string,
): [string, string | null][] {
  return [
    ["page", String(pageIndex)],
    ["rect", annotation.rect.map(formatNumber).join(",")],
    ["color", annotation.color],
    ["flags", flags],
    ["name", annotation.id],
    ["title", annotation.author],
    ["subject", annotation.subject || null],
  ];
}

function customDataNode(data: Record<string, string>): XmlNode[] {
  return Object.keys(data).length > 0
    ? [node("trn-custom-data", [["bytes", JSON.stringify(data)]])]
    : [];
}

/** The serializer checks its own output; the reason it cannot be read back is not reported. */
function ignoreWarning(): void {}

/** Parses a single serialized element the way {@link parseXfdf} would see it. */
function reparse(xml: string): Element {
  const document = new DOMParser().parseFromString(
    `<xfdf xmlns="${XFDF_NAMESPACE}"><annots>${xml}</annots></xfdf>`,
    "application/xml",
  );
  // writeXml only produces well-formed XML, so the element is always present.
  return document.getElementsByTagNameNS(XFDF_NAMESPACE, "annots")[0].firstElementChild as Element;
}

function annotationNode(annotation: Annotation, pageIndex: number): XmlNode | null {
  const specific = typeSpecific(annotation);
  const customData: Record<string, string> = {};
  if ("text" in annotation && annotation.type !== "freetext" && annotation.text !== undefined) {
    customData[PREVIEW_KEY] = annotation.text;
  }
  const build = () =>
    node(
      ELEMENT_NAMES[annotation.type],
      [
        ...commonAttributes(
          { ...annotation, rect: outerRect(annotation) },
          pageIndex,
          annotation.locked ? "print,locked" : "print",
        ),
        ["date", optionalDate(annotation.modifiedAt)],
        ["creationdate", optionalDate(annotation.createdAt)],
        ["opacity", annotation.opacity === 1 ? null : formatNumber(annotation.opacity)],
        ...specific.attributes,
      ],
      [...customDataNode(customData), ...specific.children],
    );
  const plain = build();
  const reparsed = readBaseAnnotation(reparse(writeXml(plain)), annotation.pageId, ignoreWarning);
  // No XFDF reader can use an element without geometry (e.g. a non-finite rect).
  if (!reparsed) return null;
  const overrides = diffAnnotation(annotation, reparsed);
  // Mirrored even though the attributes are lossless: an older reader rejects the unknown key and
  // opens read-only instead of saving the callout back as a plain text box (AP2.5).
  if (annotation.type === "freetext" && annotation.callout) overrides.callout = annotation.callout;
  if (Object.keys(overrides).length === 0) return plain;
  customData[NDV_DATA_KEY] = JSON.stringify(overrides);
  return build();
}

/** The strike-out of a replace mark, grouped with its caret (`${id}-s`, AP3.5). */
function replacedNode(caret: Annotation, quadPoints: number[], pageIndex: number): XmlNode {
  return node("strikeout", [
    ...commonAttributes(
      { ...caret, id: `${caret.id}-s`, rect: quadPointsBounds(quadPoints) },
      pageIndex,
      caret.locked ? "print,locked" : "print",
    ),
    ["date", optionalDate(caret.modifiedAt)],
    ["creationdate", optionalDate(caret.createdAt)],
    ["opacity", caret.opacity === 1 ? null : formatNumber(caret.opacity)],
    ["inreplyto", caret.id],
    ["replyType", "group"],
    ["coords", quadPoints.map(formatNumber).join(",")],
  ]);
}

function replyNode(reply: Reply, parent: Annotation, pageIndex: number): XmlNode {
  const build = (customData: Record<string, string>) =>
    node(
      "text",
      [
        ...commonAttributes(
          { ...parent, id: reply.id, author: reply.author, subject: "Comment" },
          pageIndex,
          "print,nozoom,norotate",
        ),
        ["date", optionalDate(reply.createdAt)],
        ["creationdate", optionalDate(reply.createdAt)],
        ["inreplyto", parent.id],
        ["icon", "Comment"],
      ],
      [...customDataNode(customData), ...contentsChild(reply.contents)],
    );
  const plain = build({});
  const overrides = diffReply(reply, readBaseReply(reparse(writeXml(plain))));
  return Object.keys(overrides).length === 0
    ? plain
    : build({ [NDV_DATA_KEY]: JSON.stringify(overrides) });
}

const STATE_NAMES: Record<Annotation["status"], string> = {
  none: "None",
  accepted: "Accepted",
  rejected: "Rejected",
  cancelled: "Cancelled",
  completed: "Completed",
};

function stateNode(annotation: Annotation, pageIndex: number): XmlNode {
  const state = STATE_NAMES[annotation.status];
  const date = optionalDate(annotation.modifiedAt) ?? optionalDate(annotation.createdAt);
  return node(
    "text",
    [
      ...commonAttributes(
        { ...annotation, id: `${annotation.id}-review`, subject: "Comment" },
        pageIndex,
        "hidden,nozoom,norotate,print",
      ),
      ["date", date],
      ["creationdate", date],
      ["inreplyto", annotation.id],
      ["icon", "Comment"],
      ["statemodel", "Review"],
      ["state", state],
    ],
    contentsChild(`${state} set by ${annotation.author}`),
  );
}

function fieldValueStrings(
  name: string,
  value: FieldValue,
  fields: readonly FormWidget[],
): string[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "boolean") {
    const widget = fields.find((field) => field.name === name && field.type === "checkbox");
    return [value ? widget?.exportValue || "Yes" : "Off"];
  }
  const isRadio = fields.some((field) => field.name === name && field.type === "radio");
  return [isRadio && value === "" ? "Off" : value];
}

interface FieldTreeNode {
  values: string[] | null;
  children: Map<string, FieldTreeNode>;
}

function buildFieldTree(model: DocumentModel): FieldTreeNode {
  const root: FieldTreeNode = { values: null, children: new Map() };
  // FD3: a label's text is part of the form design, never a value a sidecar could override.
  const labels = new Set(model.fields.filter((w) => w.type === "label").map((w) => w.name));
  for (const [name, value] of Object.entries(model.formValues)) {
    if (labels.has(name)) continue;
    let current = root;
    for (const part of name.split(".")) {
      let child = current.children.get(part);
      if (!child) {
        child = { values: null, children: new Map() };
        current.children.set(part, child);
      }
      current = child;
    }
    current.values = fieldValueStrings(name, value, model.fields);
  }
  return root;
}

function fieldNodes(tree: FieldTreeNode): XmlNode[] {
  return [...tree.children].map(([name, child]) =>
    node(
      "field",
      [["name", name]],
      [...(child.values ?? []).map((value) => node("value", [], [value])), ...fieldNodes(child)],
    ),
  );
}

/**
 * Writes the model's annotations and form values as XFDF in the format the host stores.
 *
 * Element and attribute names follow the XFDF the host has stored so far. Replies become
 * `<text inreplyto>` elements and review status a state annotation
 * (`statemodel="Review"`). Model properties that standard XFDF cannot express
 * (ink or text stamp appearances, signature flag, sub-second timestamps, `sourceId`…)
 * are stored as JSON under the `ndv-data` key of `<trn-custom-data>`, so
 * `parseXfdf(serializeXfdf(model), model.pages, model.fields)` returns every
 * annotation unchanged. Annotations on pages missing from `model.pages`, and
 * annotations without usable geometry (non-finite rect), are skipped.
 *
 * @param model - Document model to export.
 * @param deletedIds - Names written as a `<delete>` command (annotations embedded in the PDF that
 *   the user removed), so they stay removed when the XFDF is imported again.
 * @returns XFDF document text.
 * @example
 * const xfdf = serializeXfdf(model);
 */
export function serializeXfdf(model: DocumentModel, deletedIds: readonly string[] = []): string {
  const pageIndex = new Map(model.pages.map((page, index) => [page.id, index]));
  const annots: XmlNode[] = [];
  for (const annotation of model.annotations) {
    const index = pageIndex.get(annotation.pageId);
    if (index === undefined) continue;
    const element = annotationNode(annotation, index);
    if (!element) continue;
    annots.push(element);
    if (annotation.type === "caret" && annotation.replaced)
      annots.push(replacedNode(annotation, annotation.replaced.quadPoints, index));
    for (const reply of annotation.replies) annots.push(replyNode(reply, annotation, index));
    if (annotation.status !== "none") annots.push(stateNode(annotation, index));
  }
  const firstPage = model.pages[0];
  const root = node(
    "xfdf",
    [
      ["xmlns", XFDF_NAMESPACE],
      ["xml:space", "preserve"],
    ],
    [
      node("fields", [], fieldNodes(buildFieldTree(model))),
      node("annots", [], annots),
      ...(deletedIds.length > 0
        ? [
            node(
              "delete",
              [],
              deletedIds.map((id) => node("id", [], [id])),
            ),
          ]
        : []),
      ...(firstPage
        ? [
            node(
              "pages",
              [],
              [node("defmtx", [["matrix", `1,0,0,-1,0,${formatNumber(firstPage.height)}`]])],
            ),
          ]
        : []),
    ],
  );
  return `<?xml version="1.0" encoding="UTF-8" ?>${writeXml(root)}`;
}
