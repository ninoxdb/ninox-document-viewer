import { PDFDocument, PDFHexString, PDFName, type PDFObject, type PDFRef } from "@cantoo/pdf-lib";

/** A layer of {@link buildLayeredPdf}: a filled rectangle inside one optional content group. */
export interface FixtureLayer {
  name: string;
  /** In `/D /OFF` instead of `/D /ON`. */
  hidden?: boolean;
  /** Fill colour as RGB components 0–1. */
  color: [number, number, number];
  /** Rectangle x, y, width, height in points. */
  rect: [number, number, number, number];
  /** `/Usage` states the viewer applies on top of `/D`. */
  viewState?: "ON" | "OFF";
  printState?: "ON" | "OFF";
}

/** Options for {@link buildLayeredPdf}. */
export interface LayeredPdfOptions {
  layers: FixtureLayer[];
  /** Page size in points; defaults to 300 × 200. */
  size?: [number, number];
  /** Leave out `/D /Order`. */
  noOrder?: boolean;
  /** `/D /BaseState`. */
  baseState?: "ON" | "OFF";
  /** Put all layers into one radio-button group. */
  radio?: boolean;
}

/** Result of {@link buildLayeredPdf}. */
export interface LayeredPdf {
  bytes: Uint8Array;
  /** pdf.js ids of the groups, in the order of `options.layers`. */
  ids: string[];
}

/**
 * Builds a synthetic one-page PDF with optional content groups (layers).
 *
 * @param options - Layers and default configuration.
 * @returns The PDF and the pdf.js ids of its groups.
 */
export async function buildLayeredPdf(options: LayeredPdfOptions): Promise<LayeredPdf> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const { context } = doc;
  const page = doc.addPage(options.size ?? [300, 200]);
  const refs: PDFRef[] = options.layers.map((layer) => {
    const group = context.obj({ Type: "OCG", Name: PDFHexString.fromText(layer.name) });
    const usage = context.obj({});
    if (layer.viewState) usage.set(PDFName.of("View"), context.obj({ ViewState: layer.viewState }));
    if (layer.printState) {
      usage.set(PDFName.of("Print"), context.obj({ PrintState: layer.printState }));
    }
    if (layer.viewState || layer.printState) group.set(PDFName.of("Usage"), usage);
    return context.register(group);
  });

  const properties: Record<string, PDFRef> = {};
  let content = "";
  options.layers.forEach((layer, i) => {
    properties[`L${i}`] = refs[i];
    const [r, g, b] = layer.color;
    const [x, y, w, h] = layer.rect;
    content += `/OC /L${i} BDC ${r} ${g} ${b} rg ${x} ${y} ${w} ${h} re f EMC\n`;
  });
  page.node.Resources()?.set(PDFName.of("Properties"), context.obj(properties));
  page.node.set(PDFName.of("Contents"), context.register(context.stream(content)));

  const config = context.obj({
    ON: refs.filter((_, i) => !options.layers[i].hidden),
    OFF: refs.filter((_, i) => options.layers[i].hidden),
  });
  const set = (key: string, value: PDFObject) => config.set(PDFName.of(key), value);
  if (!options.noOrder) set("Order", context.obj(refs));
  if (options.baseState) set("BaseState", PDFName.of(options.baseState));
  if (options.radio) set("RBGroups", context.obj([refs]));
  doc.catalog.set(PDFName.of("OCProperties"), context.obj({ OCGs: refs, D: config }));

  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, ids: refs.map((ref) => `${ref.objectNumber}R`) };
}
