import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFRef,
  type PDFContext,
  type PDFDocument,
  type PDFObjectCopier,
} from "@cantoo/pdf-lib";
import type { DocumentModel } from "../model/types";
import { asArray, asDict, nameOf, parsePdfjsId, refsOf } from "./pdfObjects";
import type { LoadedSource } from "./sources";

const OC_PROPERTIES = PDFName.of("OCProperties");

/** Optional content of one source, with references valid in the output document. */
interface LayerSet {
  refs: PDFRef[];
  visible: Map<PDFRef, boolean>;
  /** Groups the user changed; their usage states are dropped so `/D` decides. */
  changed: PDFRef[];
  order: PDFArray | undefined;
  rbGroups: PDFArray[];
}

/**
 * Writes the layer visibility chosen in the viewer into the output's `/OCProperties`.
 *
 * The default configuration `/D` is rewritten with explicit `/ON` and `/OFF` lists, so every
 * viewer opens the file (and prints it) with the layers the user saw. Layers of secondary PDFs
 * are copied along with their pages but are not listed in the primary catalog; they are added to
 * `/OCGs`, and their `/Order` is appended under a label with the source's file name.
 *
 * @param doc - Output document (the primary source, edited in place).
 * @param model - Document model with the user's layer changes.
 * @param loaded - Sources opened for export.
 * @param copiers - Copiers of the secondary sources whose pages were copied.
 */
export function writeLayerState(
  doc: PDFDocument,
  model: DocumentModel,
  loaded: ReadonlyMap<string, LoadedSource>,
  copiers: ReadonlyMap<string, PDFObjectCopier>,
): void {
  let primary: LayerSet | undefined;
  const secondary: Array<{ name: string; layers: LayerSet }> = [];
  for (const source of loaded.values()) {
    const copier = copiers.get(source.key);
    if (!source.isPrimary && !copier) continue;
    const overrides = model.layerVisibility[source.key] ?? {};
    const layers = readLayers(source.doc, overrides, copier);
    if (!layers) continue;
    if (source.isPrimary) primary = layers;
    else secondary.push({ name: source.file.name, layers });
  }
  const changed = [primary, ...secondary.map((s) => s.layers)].some((l) => l && l.changed.length);
  if (!changed && secondary.length === 0) return;

  const { context } = doc;
  const properties =
    asDict(context, doc.catalog.get(OC_PROPERTIES)) ?? context.obj({ OCGs: [], D: {} });
  doc.catalog.set(OC_PROPERTIES, properties);
  const config = defaultConfig(context, properties);
  const groups = arrayIn(context, properties, "OCGs");
  const all = [...(primary ? [primary] : []), ...secondary.map((s) => s.layers)];

  if (secondary.length > 0) {
    const order = arrayIn(context, config, "Order");
    if (order.size() === 0 && primary) for (const ref of primary.refs) order.push(ref);
    for (const { name, layers } of secondary) {
      for (const ref of layers.refs) groups.push(ref);
      order.push(labelledOrder(context, name, layers));
      if (layers.rbGroups.length > 0) {
        const rb = arrayIn(context, config, "RBGroups");
        for (const group of layers.rbGroups) rb.push(group);
      }
    }
  }

  config.delete(PDFName.of("BaseState"));
  const on = context.obj([]);
  const off = context.obj([]);
  for (const layers of all) {
    for (const ref of layers.refs) (layers.visible.get(ref) ? on : off).push(ref);
    for (const ref of layers.changed) dropUsageStates(context, ref);
  }
  config.set(PDFName.of("ON"), on);
  config.set(PDFName.of("OFF"), off);
}

/** Reads a source's groups and their visibility, mapped into the output by `copier`. */
function readLayers(
  source: PDFDocument,
  overrides: Readonly<Record<string, boolean>>,
  copier: PDFObjectCopier | undefined,
): LayerSet | undefined {
  const { context } = source;
  const properties = asDict(context, source.catalog.get(OC_PROPERTIES));
  if (!properties) return undefined;
  const refs = [...new Set(refsOf(asArray(context, properties.get(PDFName.of("OCGs")))))];
  if (refs.length === 0) return undefined;
  const config = asDict(context, properties.get(PDFName.of("D")));
  const visible = defaultVisibility(context, config, refs);
  const changed: PDFRef[] = [];
  for (const [id, value] of Object.entries(overrides)) {
    const ref = parsePdfjsId(id);
    if (!ref || !visible.has(ref)) continue;
    visible.set(ref, value);
    changed.push(ref);
  }
  const map = (ref: PDFRef) => (copier ? copier.copy(ref) : ref);
  const order = config && asArray(context, config.get(PDFName.of("Order")));
  const rbGroups = config ? arrayEntries(context, config, "RBGroups") : [];
  return {
    refs: refs.map(map),
    visible: new Map([...visible].map(([ref, value]) => [map(ref), value])),
    changed: changed.map(map),
    order: order && copier ? copier.copy(order) : order,
    rbGroups: copier ? rbGroups.map((group) => copier.copy(group)) : rbGroups,
  };
}

/** Visibility of each group in the default configuration (PDF 2.0, 8.11.4.3). */
function defaultVisibility(
  context: PDFContext,
  config: PDFDict | undefined,
  refs: readonly PDFRef[],
): Map<PDFRef, boolean> {
  const base = config ? nameOf(context, config, "BaseState") : undefined;
  const visible = new Map(refs.map((ref) => [ref, base !== "OFF"]));
  if (!config) return visible;
  for (const ref of refsOf(asArray(context, config.get(PDFName.of("ON"))))) {
    if (visible.has(ref)) visible.set(ref, true);
  }
  for (const ref of refsOf(asArray(context, config.get(PDFName.of("OFF"))))) {
    if (visible.has(ref)) visible.set(ref, false);
  }
  return visible;
}

function defaultConfig(context: PDFContext, properties: PDFDict): PDFDict {
  const existing = asDict(context, properties.get(PDFName.of("D")));
  if (existing) return existing;
  const created = context.obj({});
  properties.set(PDFName.of("D"), created);
  return created;
}

/** Returns the array under `key`, creating it when missing. */
function arrayIn(context: PDFContext, dict: PDFDict, key: string): PDFArray {
  const existing = asArray(context, dict.get(PDFName.of(key)));
  if (existing) return existing;
  const created = context.obj([]);
  dict.set(PDFName.of(key), created);
  return created;
}

function arrayEntries(context: PDFContext, dict: PDFDict, key: string): PDFArray[] {
  const array = asArray(context, dict.get(PDFName.of(key)));
  if (!array) return [];
  const entries: PDFArray[] = [];
  for (let i = 0; i < array.size(); i++) {
    const entry = asArray(context, array.get(i));
    if (entry) entries.push(entry);
  }
  return entries;
}

/** `[(file name) ...order]`: a non-selectable label above the layers of a secondary source. */
function labelledOrder(context: PDFContext, name: string, layers: LayerSet): PDFArray {
  const labelled = context.obj([PDFHexString.fromText(name)]);
  if (layers.order) {
    for (let i = 0; i < layers.order.size(); i++) labelled.push(layers.order.get(i));
  } else {
    for (const ref of layers.refs) labelled.push(ref);
  }
  return labelled;
}

/**
 * Removes `/ViewState` and `/PrintState` of a group. Viewers apply them on top of `/D` (pdf.js
 * always, Acrobat through `/AS`), which would undo the user's choice on screen or on paper.
 */
function dropUsageStates(context: PDFContext, ref: PDFRef): void {
  const usage = asDict(context, asDict(context, ref)?.get(PDFName.of("Usage")));
  if (!usage) return;
  asDict(context, usage.get(PDFName.of("View")))?.delete(PDFName.of("ViewState"));
  asDict(context, usage.get(PDFName.of("Print")))?.delete(PDFName.of("PrintState"));
}
