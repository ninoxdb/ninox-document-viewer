/**
 * Builds tiny synthetic JPEG byte streams. Only the marker structure matters to
 * the EXIF reader, so the files carry no real image data.
 */

/** TIFF tag number of the EXIF orientation. */
export const ORIENTATION_TAG = 0x0112;

/** One IFD entry of type SHORT with a single value. */
export interface TiffTag {
  tag: number;
  value: number;
}

/** Options for {@link exifPayload}. */
export interface ExifOptions {
  /** `II` (Intel) or `MM` (Motorola) byte order. Defaults to little-endian. */
  littleEndian?: boolean;
  /** IFD0 entries in file order. */
  tags?: readonly TiffTag[];
  /** Offset of IFD0 from the TIFF header start; defaults to directly after the header. */
  ifdOffset?: number;
}

/**
 * APP1 payload: `Exif\0\0` followed by a TIFF header and IFD0.
 *
 * @param options - Byte order, tags and IFD offset.
 * @returns The payload bytes.
 */
export function exifPayload(options: ExifOptions = {}): Uint8Array {
  const { littleEndian = true, tags = [], ifdOffset = 8 } = options;
  const tiffLength = 8 + 2 + tags.length * 12 + 4;
  const bytes = new Uint8Array(6 + tiffLength);
  bytes.set([0x45, 0x78, 0x69, 0x66, 0, 0]);
  const view = new DataView(bytes.buffer, 6);
  view.setUint16(0, littleEndian ? 0x4949 : 0x4d4d);
  view.setUint16(2, 42, littleEndian);
  view.setUint32(4, ifdOffset, littleEndian);
  view.setUint16(8, tags.length, littleEndian);
  tags.forEach(({ tag, value }, index) => {
    const entry = 10 + index * 12;
    view.setUint16(entry, tag, littleEndian);
    view.setUint16(entry + 2, 3, littleEndian);
    view.setUint32(entry + 4, 1, littleEndian);
    view.setUint16(entry + 8, value, littleEndian);
  });
  return bytes;
}

/**
 * A JPEG marker segment with a length field.
 *
 * @param marker - Two-byte marker such as `0xffe1`.
 * @param payload - Segment data after the length field.
 * @returns Marker, big-endian length (including itself) and payload.
 */
export function segment(marker: number, payload: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(4 + payload.length);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, marker);
  view.setUint16(2, payload.length + 2);
  bytes.set(payload, 4);
  return bytes;
}

/** APP0 JFIF segment, as written by most encoders before APP1. */
export function jfifSegment(): Uint8Array {
  return segment(0xffe0, new Uint8Array([0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]));
}

/** APP1 segment with a non-EXIF (XMP-style) identifier. */
export function xmpSegment(): Uint8Array {
  return segment(0xffe1, new TextEncoder().encode("http://ns.adobe.com/xap/1.0/\0"));
}

/**
 * Concatenates SOI, the given segments, a start-of-scan segment and EOI.
 *
 * @param segments - Segments between SOI and SOS.
 * @returns The JPEG bytes.
 */
export function buildJpeg(...segments: Uint8Array[]): Uint8Array {
  const sos = segment(0xffda, new Uint8Array([1, 1, 0, 0, 0x3f, 0]));
  const parts = [new Uint8Array([0xff, 0xd8]), ...segments, sos, new Uint8Array([0xff, 0xd9])];
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

/**
 * A JPEG with JFIF and EXIF segments carrying an orientation tag.
 *
 * @param orientation - Orientation value to store.
 * @param littleEndian - TIFF byte order.
 * @returns The JPEG bytes.
 */
export function buildOrientedJpeg(orientation: number, littleEndian = true): Uint8Array {
  return buildJpeg(
    jfifSegment(),
    segment(
      0xffe1,
      exifPayload({ littleEndian, tags: [{ tag: ORIENTATION_TAG, value: orientation }] }),
    ),
  );
}
