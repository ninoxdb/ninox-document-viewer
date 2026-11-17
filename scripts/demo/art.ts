/**
 * Shared artwork for the demo samples: a small mountain-lake PNG drawn pixel by pixel, so the
 * demo files need no stock photo and can be rebuilt byte-for-byte.
 */
import { crc32, deflateSync } from "node:zlib";

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const mix = (a: number[], b: number[], t: number): number[] =>
  a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(1, Math.max(0, t))));

/** Height of a ridge at x (0..1), as a fraction of the image height measured from the top. */
function ridge(x: number, base: number, amplitude: number, seed: number): number {
  return (
    base -
    amplitude *
      (0.55 * Math.sin(x * 5 + seed) +
        0.3 * Math.sin(x * 11 + seed * 2.3) +
        0.15 * Math.sin(x * 23 + seed * 4.1))
  );
}

/** A mountain lake at dusk: sky gradient, sun, two ridges, and the lake with their reflection. */
export function makeLandscapePng(width: number, height: number): Buffer {
  const skyTop = [28, 58, 112];
  const skyLow = [244, 176, 120];
  const farRidge = [92, 104, 148];
  const nearRidge = [38, 52, 84];
  const lakeTop = [96, 120, 164];
  const lakeLow = [30, 48, 86];
  const horizon = 0.68;
  const rowLength = 1 + width * 3;
  const raw = Buffer.alloc(rowLength * height);
  for (let y = 0; y < height; y++) {
    raw[y * rowLength] = 0;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      // Reflection samples the scene mirrored around the horizon.
      const mirrored = v > horizon;
      const sy = mirrored ? horizon - (v - horizon) : v;
      let rgb = mix(skyTop, skyLow, sy / horizon);
      const sun = (u - 0.72) ** 2 * 1.6 + (sy - 0.42) ** 2 < 0.012;
      if (sun) rgb = [255, 232, 170];
      if (sy > ridge(u, 0.5, 0.1, 1.2)) rgb = farRidge;
      if (sy > ridge(u, 0.6, 0.12, 4.4)) rgb = nearRidge;
      if (mirrored) {
        rgb = mix(rgb, mix(lakeTop, lakeLow, (v - horizon) / (1 - horizon)), 0.55);
        // Faint ripples.
        if (Math.sin(y * 1.7 + Math.sin(x * 0.2) * 3) > 0.92) rgb = mix(rgb, [255, 255, 255], 0.12);
      }
      raw.set(rgb, y * rowLength + 1 + x * 3);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Fixed timestamp so regenerating a demo file produces identical bytes. */
export const FIXED_DATE = new Date("2026-01-01T00:00:00Z");
export const PDF_DATE = "D:20260101000000Z";

/** Name of the fictional club all demo files are about. */
export const CLUB = "Alpine Trail Club";
