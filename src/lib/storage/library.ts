import { z } from "zod";
import type { StampAppearance } from "../model/types";

const point = z.object({ x: z.number(), y: z.number() });
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
// Only formats the PDF exporter can embed.
const imageDataUrl = z.string().regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/);

const appearanceSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    label: z.string().min(1).max(60),
    subLabel: z.string().max(120).optional(),
    color: hex,
  }),
  z.object({ kind: z.literal("image"), dataUrl: imageDataUrl }),
  z.object({
    kind: z.literal("ink"),
    strokes: z.array(z.array(point).max(5000)).max(200),
    color: hex,
    strokeWidth: z.number().positive().max(50),
    aspectRatio: z.number().positive().max(100),
  }),
]);

const definitionSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().max(100),
  createdAt: z.string(),
  appearance: appearanceSchema,
});

/** A saved signature or custom stamp. */
export interface LibraryItem {
  id: string;
  name: string;
  createdAt: string;
  appearance: StampAppearance;
}

/** Which collection a library file belongs to. */
export type LibraryKind = "signatures" | "stamps";

/** A stored library list: a file kind or the workspace's shared stamps (storage key `library:workspace-stamps`). */
export type LibraryList = LibraryKind | "workspace-stamps";

const FORMAT = "ninoxdocumentviewer-library";

/** Raised when an imported library file is not valid. */
export class LibraryFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LibraryFormatError";
  }
}

/**
 * Serializes saved signatures or stamps into a downloadable JSON file.
 *
 * @param kind - Collection type, checked again on import.
 * @param items - Items to export.
 * @returns Pretty-printed JSON.
 */
export function serializeLibrary(kind: LibraryKind, items: readonly LibraryItem[]): string {
  return JSON.stringify({ format: FORMAT, version: 1, kind, items }, null, 2);
}

/**
 * Parses and validates a library file.
 *
 * @param kind - Expected collection type.
 * @param json - File contents.
 * @returns The items in the file.
 * @throws {LibraryFormatError} When the file is not JSON, not a library file, of another kind, or has invalid items.
 */
export function parseLibrary(kind: LibraryKind, json: string): LibraryItem[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new LibraryFormatError("The file is not valid JSON.");
  }
  const parsed = z
    .object({
      format: z.literal(FORMAT),
      version: z.literal(1),
      kind: z.enum(["signatures", "stamps"]),
      items: z.array(definitionSchema).max(500),
    })
    .safeParse(data);
  if (!parsed.success)
    throw new LibraryFormatError("The file is not an NinoxDocumentViewer library.");
  if (parsed.data.kind !== kind) {
    throw new LibraryFormatError(`The file contains ${parsed.data.kind}, not ${kind}.`);
  }
  return parsed.data.items;
}

/**
 * Validates library items read from storage, dropping invalid entries.
 *
 * @param stored - Value from storage.
 * @returns Valid items.
 */
export function sanitizeLibrary(stored: unknown): LibraryItem[] {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((item) => {
    const parsed = definitionSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * Merges imported items into a collection; items with a known id replace the old one.
 *
 * @param current - Existing items.
 * @param incoming - Imported items.
 * @returns The merged list, existing order first.
 */
export function mergeLibrary(
  current: readonly LibraryItem[],
  incoming: readonly LibraryItem[],
): LibraryItem[] {
  const byId = new Map(incoming.map((item) => [item.id, item]));
  const merged = current.map((item) => byId.get(item.id) ?? item);
  const known = new Set(current.map((item) => item.id));
  return [...merged, ...incoming.filter((item) => !known.has(item.id))];
}
