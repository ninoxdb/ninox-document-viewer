import { describe, expect, it } from "vitest";
import {
  ORIENTATION_TAG,
  buildJpeg,
  buildOrientedJpeg,
  exifPayload,
  jfifSegment,
  segment,
  xmpSegment,
} from "../../../tests/fixtures/jpeg";
import { readJpegOrientation } from "./exif";

const MAKE_TAG = 0x010f;

const exifSegment = (options: Parameters<typeof exifPayload>[0]) =>
  segment(0xffe1, exifPayload(options));

describe("readJpegOrientation", () => {
  it("reads the orientation from a little-endian TIFF header", () => {
    const bytes = buildOrientedJpeg(6, true);

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(6);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    "reads orientation %i from a big-endian TIFF header",
    (value) => {
      const bytes = buildOrientedJpeg(value, false);

      const orientation = readJpegOrientation(bytes);

      expect(orientation).toBe(value);
    },
  );

  it("finds the orientation after other IFD entries", () => {
    const bytes = buildJpeg(
      exifSegment({
        tags: [
          { tag: MAKE_TAG, value: 7 },
          { tag: ORIENTATION_TAG, value: 8 },
        ],
      }),
    );

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(8);
  });

  it("skips APP1 segments that are not EXIF", () => {
    const bytes = buildJpeg(
      xmpSegment(),
      exifSegment({ tags: [{ tag: ORIENTATION_TAG, value: 3 }] }),
    );

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(3);
  });

  it("respects the byte offset of a view into a larger buffer", () => {
    const jpeg = buildOrientedJpeg(5);
    const buffer = new Uint8Array(jpeg.length + 16);
    buffer.set(jpeg, 16);

    const orientation = readJpegOrientation(buffer.subarray(16));

    expect(orientation).toBe(5);
  });

  it("returns 1 when the orientation tag is missing", () => {
    const bytes = buildJpeg(exifSegment({ tags: [{ tag: MAKE_TAG, value: 6 }] }));

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(1);
  });

  it("returns 1 when IFD0 has no entries", () => {
    const bytes = buildJpeg(exifSegment({ tags: [] }));

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(1);
  });

  it("returns 1 when there is no EXIF segment", () => {
    const bytes = buildJpeg(jfifSegment());

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(1);
  });

  it.each([0, 9, 0xffff])("returns 1 for the out-of-range orientation value %i", (value) => {
    const bytes = buildOrientedJpeg(value);

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(1);
  });

  it("returns 1 for an empty byte array", () => {
    const orientation = readJpegOrientation(new Uint8Array(0));

    expect(orientation).toBe(1);
  });

  it("returns 1 for fewer than four bytes", () => {
    const orientation = readJpegOrientation(new Uint8Array([0xff, 0xd8, 0xff]));

    expect(orientation).toBe(1);
  });

  it("returns 1 when the file does not start with a JPEG SOI marker", () => {
    const bytes = buildOrientedJpeg(6);
    bytes[1] = 0xd9;

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(1);
  });

  it("stops at the start of scan and ignores EXIF data after it", () => {
    const bytes = buildJpeg(
      segment(0xffda, new Uint8Array([1, 1, 0, 0, 0x3f, 0])),
      exifSegment({ tags: [{ tag: ORIENTATION_TAG, value: 6 }] }),
    );

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(1);
  });

  it("stops at bytes that are not a marker", () => {
    const bytes = buildJpeg(
      segment(0x0010, new Uint8Array(2)),
      exifSegment({ tags: [{ tag: ORIENTATION_TAG, value: 6 }] }),
    );

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(1);
  });

  it("returns 1 when the file ends inside the EXIF identifier", () => {
    const bytes = buildOrientedJpeg(6);
    const app1 = 2 + jfifSegment().length;

    const orientation = readJpegOrientation(bytes.slice(0, app1 + 9));

    expect(orientation).toBe(1);
  });

  it("returns 1 when the file ends inside the TIFF header", () => {
    const bytes = buildJpeg(exifSegment({ tags: [{ tag: ORIENTATION_TAG, value: 6 }] }));
    const tiff = 2 + 10;

    const orientation = readJpegOrientation(bytes.slice(0, tiff + 7));

    expect(orientation).toBe(1);
  });

  it("returns 1 when the IFD offset points past the end of the file", () => {
    const bytes = buildJpeg(
      exifSegment({ ifdOffset: 10_000, tags: [{ tag: ORIENTATION_TAG, value: 6 }] }),
    );

    const orientation = readJpegOrientation(bytes);

    expect(orientation).toBe(1);
  });

  it("returns 1 when the file ends inside an IFD entry", () => {
    const bytes = buildJpeg(exifSegment({ tags: [{ tag: ORIENTATION_TAG, value: 6 }] }));
    const firstEntry = 2 + 10 + 8 + 2;

    const orientation = readJpegOrientation(bytes.slice(0, firstEntry + 11));

    expect(orientation).toBe(1);
  });
});
