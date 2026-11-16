/** Layers of {@link buildDxf}: name and AutoCAD colour index. */
export const DXF_LAYERS = {
  walls: { name: "Walls", color: 1 },
  labels: { name: "Labels", color: 5 },
} as const;

/** Drawing extents of {@link buildDxf}, in drawing units. */
export const DXF_EXTENTS = { minX: 0, maxX: 400, minY: 0, maxY: 200 } as const;

type Pair = [code: number, value: string | number];

const serialize = (pairs: Pair[]) => pairs.map(([code, value]) => `${code}\n${value}\n`).join("");

function line(layer: string, x1: number, y1: number, x2: number, y2: number): Pair[] {
  return [
    [0, "LINE"],
    [8, layer],
    [10, x1],
    [20, y1],
    [30, 0],
    [11, x2],
    [21, y2],
    [31, 0],
  ];
}

function layerEntry(name: string, color: number): Pair[] {
  return [
    [0, "LAYER"],
    [2, name],
    [70, 0],
    [62, color],
    [6, "CONTINUOUS"],
  ];
}

/**
 * Builds a synthetic ASCII DXF (R12 subset): a red rectangle on layer "Walls" filling the
 * extents, a filled blue square and a text on layer "Labels".
 *
 * @returns The DXF file as text.
 */
export function buildDxf(): string {
  const { minX, maxX, minY, maxY } = DXF_EXTENTS;
  const walls = DXF_LAYERS.walls.name;
  const labels = DXF_LAYERS.labels.name;
  return serialize([
    [0, "SECTION"],
    [2, "HEADER"],
    [9, "$ACADVER"],
    [1, "AC1009"],
    [9, "$EXTMIN"],
    [10, minX],
    [20, minY],
    [30, 0],
    [9, "$EXTMAX"],
    [10, maxX],
    [20, maxY],
    [30, 0],
    [0, "ENDSEC"],
    [0, "SECTION"],
    [2, "TABLES"],
    [0, "TABLE"],
    [2, "LAYER"],
    [70, 2],
    ...layerEntry(walls, DXF_LAYERS.walls.color),
    ...layerEntry(labels, DXF_LAYERS.labels.color),
    [0, "ENDTAB"],
    [0, "ENDSEC"],
    [0, "SECTION"],
    [2, "ENTITIES"],
    ...line(walls, minX, minY, maxX, minY),
    ...line(walls, maxX, minY, maxX, maxY),
    ...line(walls, maxX, maxY, minX, maxY),
    ...line(walls, minX, maxY, minX, minY),
    // SOLID corners are listed in Z order: 1, 2, 4, 3.
    [0, "SOLID"],
    [8, labels],
    [10, 250],
    [20, 50],
    [30, 0],
    [11, 350],
    [21, 50],
    [31, 0],
    [12, 250],
    [22, 150],
    [32, 0],
    [13, 350],
    [23, 150],
    [33, 0],
    [0, "TEXT"],
    [8, labels],
    [10, 40],
    [20, 80],
    [30, 0],
    [40, 30],
    [1, "Room A"],
    [0, "ENDSEC"],
    [0, "EOF"],
  ]);
}

/** The first bytes of a DWG 2018 file; enough for the viewer to recognise and refuse it. */
export function buildDwgHeader(): Uint8Array {
  const bytes = new Uint8Array(128);
  bytes.set(new TextEncoder().encode("AC1032"), 0);
  return bytes;
}
