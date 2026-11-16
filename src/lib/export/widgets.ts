import { PDFName, type PDFDict, type PDFObjectCopier, type PDFRef } from "@cantoo/pdf-lib";
import type { DocumentModel, FormWidget } from "../model/types";
import type { OutputPage } from "./assemble";
import { isWidget } from "./formTree";
import {
  annotsOf,
  asArray,
  asDict,
  numbersOf,
  parsePdfjsId,
  refsOf,
  removeRef,
} from "./pdfObjects";
import type { LoadedSource } from "./sources";

/** Inputs for {@link placeImportedWidgets}. */
export interface PlaceWidgetsInput {
  model: DocumentModel;
  outputPages: readonly OutputPage[];
  pageById: ReadonlyMap<string, OutputPage>;
  loaded: ReadonlyMap<string, LoadedSource>;
  copiers: ReadonlyMap<string, PDFObjectCopier>;
}

/** An imported widget on an output page: its dictionary and its state when the file was opened. */
export interface PlacedWidget {
  dict: PDFDict;
  opened: FormWidget | undefined;
}

const RECT_TOLERANCE = 0.01;

/**
 * Finds which loaded source an imported widget came from: the source of its model page, or else
 * the source that lists its id as imported.
 *
 * @param model - Document model.
 * @param widget - Model widget with `sourceId`.
 * @param loaded - Loaded PDF sources.
 * @returns The source, or `undefined` when it is not loaded.
 */
export function widgetSource(
  model: DocumentModel,
  widget: FormWidget,
  loaded: ReadonlyMap<string, LoadedSource>,
): LoadedSource | undefined {
  const page = model.pages.find((p) => p.id === widget.pageId);
  if (page?.source.kind === "pdf") return loaded.get(page.source.sourceKey);
  return [...loaded.values()].find((s) => s.file.importedIds.includes(widget.sourceId ?? ""));
}

/**
 * Collects, per source, the widget references the model still holds. Those widgets stay in the
 * file; all other imported annotations and widgets are stripped.
 *
 * @param model - Document model.
 * @param loaded - Loaded PDF sources.
 * @returns Kept widget references by source key.
 */
export function keptWidgetRefs(
  model: DocumentModel,
  loaded: ReadonlyMap<string, LoadedSource>,
): Map<string, Set<PDFRef>> {
  const kept = new Map<string, Set<PDFRef>>();
  for (const widget of model.fields) {
    const ref = widget.sourceId === undefined ? undefined : parsePdfjsId(widget.sourceId);
    const source = ref && widgetSource(model, widget, loaded);
    if (!ref || !source) continue;
    const set = kept.get(source.key) ?? new Set<PDFRef>();
    set.add(ref);
    kept.set(source.key, set);
  }
  return kept;
}

/**
 * Moves every imported widget the model kept onto the output page of its model page and applies
 * a changed rectangle. Widgets whose page is not exported are taken off all pages; field pruning
 * then removes them from the form.
 *
 * @param input - Model, output pages and sources.
 * @returns Widget dictionaries whose rectangle changed (their appearance must be regenerated), and
 *   `placed`: the output dictionary and opened state of each placed widget by model id (FD0).
 */
export function placeImportedWidgets(
  input: PlaceWidgetsInput,
): Set<PDFDict> & { placed: Map<string, PlacedWidget> } {
  const changed = Object.assign(new Set<PDFDict>(), { placed: new Map<string, PlacedWidget>() });
  const location = locateAnnotations(input.outputPages);
  for (const widget of input.model.fields) {
    const srcRef = widget.sourceId === undefined ? undefined : parsePdfjsId(widget.sourceId);
    const source = srcRef && widgetSource(input.model, widget, input.loaded);
    if (!srcRef || !source) continue;
    const target = input.pageById.get(widget.pageId);
    const copier = input.copiers.get(source.key);
    // Copying a widget of another file is only worth it when it lands on an output page.
    if (!source.isPrimary && (!copier || !target)) continue;
    const ref = source.isPrimary ? srcRef : (copier as PDFObjectCopier).copy(srcRef);
    const current = location.get(ref);
    if (current && current !== target) {
      removeRef(annotsOf(current.page.doc.context, current.page.node), ref);
    }
    if (!target) continue;
    const { context } = target.page.doc;
    const dict = asDict(context, ref);
    if (!dict || !isWidget(context, dict)) continue;
    if (current !== target) annotsOf(context, target.page.node).push(ref);
    const opened = source.file.openedFields?.find((w) => w.sourceId === widget.sourceId);
    changed.placed.set(widget.id, { dict, opened });
    if (rectChanged(numbersOf(context, dict, "Rect"), widget.rect)) {
      dict.set(PDFName.of("Rect"), context.obj([...widget.rect]));
      changed.add(dict);
    }
  }
  return changed;
}

function locateAnnotations(outputPages: readonly OutputPage[]): Map<PDFRef, OutputPage> {
  const location = new Map<PDFRef, OutputPage>();
  for (const output of outputPages) {
    const annots = asArray(output.page.doc.context, output.page.node.get(PDFName.of("Annots")));
    for (const ref of refsOf(annots)) location.set(ref, output);
  }
  return location;
}

function rectChanged(current: number[] | undefined, next: readonly number[]): boolean {
  if (!current || current.length !== 4) return true;
  const normalized = [
    Math.min(current[0], current[2]),
    Math.min(current[1], current[3]),
    Math.max(current[0], current[2]),
    Math.max(current[1], current[3]),
  ];
  return normalized.some((value, i) => Math.abs(value - next[i]) > RECT_TOLERANCE);
}

/**
 * Lists the widget annotations on the output pages.
 *
 * @param outputPages - Output pages.
 * @returns Widget references in page order.
 */
export function widgetsOnPages(outputPages: readonly OutputPage[]): PDFRef[] {
  const widgets: PDFRef[] = [];
  for (const { page } of outputPages) {
    const { context } = page.doc;
    for (const ref of refsOf(asArray(context, page.node.get(PDFName.of("Annots"))))) {
      const dict = asDict(context, ref);
      if (dict && isWidget(context, dict)) widgets.push(ref);
    }
  }
  return widgets;
}
