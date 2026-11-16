/** An optional content group (layer) of a PDF source. */
export interface LayerGroup {
  /** pdf.js id of the group dictionary, e.g. `"12R"`. */
  id: string;
  name: string;
  /** Visibility when the file is opened, from `/OCProperties /D` and the group's view usage. */
  defaultVisible: boolean;
  /** Groups that share a radio-button group with this one; turning it on turns them off. */
  exclusiveWith: string[];
}

/** An entry of the layer tree: a layer, or a label grouping further entries. */
export type LayerNode =
  { kind: "layer"; id: string } | { kind: "label"; name: string | null; children: LayerNode[] };

/** The layers of one PDF source as shown in the layers panel. */
export interface SourceLayers {
  sourceKey: string;
  fileName: string;
  groups: LayerGroup[];
  tree: LayerNode[];
}

/** One group as pdf.js' `OptionalContentConfig` iterator yields it. */
export interface PdfJsGroupEntry {
  name: string | null;
  visible: boolean;
  rbGroups: ReadonlyArray<Iterable<string>>;
}

/**
 * Describes the layers of a PDF from pdf.js' optional content config.
 *
 * @param sourceKey - Key of the source the config belongs to.
 * @param fileName - File name shown above the tree when several files are merged.
 * @param order - `OptionalContentConfig.getOrder()`: ids and `{ name, order }` labels, nested.
 * @param entries - `[id, group]` pairs from iterating the config, read before any change.
 * @returns The layers, or `null` when the PDF has none.
 * @example
 * const config = await pdf.getOptionalContentConfig();
 * const layers = describeLayers(key, "plan.pdf", config.getOrder(), [...config]);
 */
export function describeLayers(
  sourceKey: string,
  fileName: string,
  order: unknown,
  entries: Iterable<[string, PdfJsGroupEntry]>,
): SourceLayers | null {
  const groups: LayerGroup[] = [];
  for (const [id, group] of entries) {
    const peers = new Set<string>();
    for (const rbGroup of group.rbGroups) for (const peer of rbGroup) peers.add(peer);
    peers.delete(id);
    groups.push({
      id,
      name: group.name ?? id,
      defaultVisible: group.visible,
      exclusiveWith: [...peers],
    });
  }
  if (groups.length === 0) return null;
  const known = new Set(groups.map((g) => g.id));
  const tree = Array.isArray(order) ? buildLayerTree(order, known) : [];
  // pdf.js lists every group somewhere in the order; fall back for configs without one.
  const listed = new Set(layerIds(tree));
  for (const group of groups) {
    if (!listed.has(group.id)) tree.push({ kind: "layer", id: group.id });
  }
  return { sourceKey, fileName, groups, tree };
}

function buildLayerTree(order: readonly unknown[], known: ReadonlySet<string>): LayerNode[] {
  const nodes: LayerNode[] = [];
  for (const entry of order) {
    if (typeof entry === "string") {
      if (known.has(entry)) nodes.push({ kind: "layer", id: entry });
    } else if (isLabel(entry)) {
      const children = buildLayerTree(entry.order, known);
      if (children.length > 0) nodes.push({ kind: "label", name: entry.name, children });
    }
  }
  return nodes;
}

function isLabel(value: unknown): value is { name: string | null; order: unknown[] } {
  if (typeof value !== "object" || value === null) return false;
  const { name, order } = value as { name?: unknown; order?: unknown };
  return (typeof name === "string" || name === null) && Array.isArray(order);
}

/**
 * Lists the layer ids of a tree in display order.
 *
 * @param nodes - Tree entries.
 * @returns The ids, depth first.
 */
export function layerIds(nodes: readonly LayerNode[]): string[] {
  return nodes.flatMap((node) => (node.kind === "layer" ? [node.id] : layerIds(node.children)));
}

/**
 * Visibility of a layer after the user's changes.
 *
 * @param group - The layer.
 * @param overrides - Visibility the user set, by layer id.
 * @returns Whether the layer is shown.
 */
export function isLayerVisible(
  group: LayerGroup,
  overrides: Readonly<Record<string, boolean>> | undefined,
): boolean {
  return overrides?.[group.id] ?? group.defaultVisible;
}

/**
 * Computes the visibility changes for showing or hiding a layer. Showing a layer of a
 * radio-button group hides the other layers of that group.
 *
 * @param group - The layer the user toggled.
 * @param visible - New visibility.
 * @returns Visibility by layer id.
 */
export function layerChanges(group: LayerGroup, visible: boolean): Record<string, boolean> {
  const changes: Record<string, boolean> = {};
  if (visible) for (const peer of group.exclusiveWith) changes[peer] = false;
  changes[group.id] = visible;
  return changes;
}
