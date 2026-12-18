import { Inflate } from "fflate";
import { CoreError } from "../errors";

/**
 * Limits for reading an Office file in the core. A file that exceeds one is refused with
 * `CoreError` `LIMIT_EXCEEDED` before (or, for sizes an archive lies about, while) anything large
 * is decompressed.
 */
export interface OfficeLimits {
  /** Largest file accepted, in bytes. Default 50 MiB, as the viewer's DOCX limit. */
  maxFileBytes: number;
  /** Most ZIP entries. Default 4000, as the viewer's PPTX limit. */
  maxEntries: number;
  /** Largest single entry, uncompressed. Default 128 MiB, as the viewer. */
  maxPartBytes: number;
  /** All entries together, uncompressed. Default 384 MiB, as the viewer. */
  maxTotalBytes: number;
  /**
   * Highest compression ratio (uncompressed / compressed) of an entry larger than 1 MiB. Default
   * 200; text XML compresses about 5 to 30 times, a ZIP bomb about 1000 times.
   */
  maxCompressionRatio: number;
  /** Deepest XML element nesting. Default 256. */
  maxXmlDepth: number;
  /**
   * Most cells in the visible sheets of a workbook, together. Default 500 000, as the viewer's
   * spreadsheet limit.
   */
  maxCells: number;
}

/** Defaults of {@link OfficeLimits}. */
export const DEFAULT_OFFICE_LIMITS: Readonly<OfficeLimits> = Object.freeze({
  maxFileBytes: 50 * 1024 * 1024,
  maxEntries: 4000,
  maxPartBytes: 128 * 1024 * 1024,
  maxTotalBytes: 384 * 1024 * 1024,
  maxCompressionRatio: 200,
  maxXmlDepth: 256,
  maxCells: 500_000,
});

/** Entries up to this size are not checked for their compression ratio. */
const RATIO_FLOOR = 1024 * 1024;
/** Compressed bytes inflated per step, so a lying entry stops within about 16 MiB of output. */
const INFLATE_CHUNK = 16 * 1024;

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const EOCD_SIZE = 22;

interface Entry {
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

function damaged(message: string): CoreError {
  return new CoreError("DAMAGED_FILE", `The Office file is damaged: ${message}`);
}

function exceeded(message: string): CoreError {
  return new CoreError("LIMIT_EXCEEDED", message);
}

function findEndOfCentralDirectory(view: DataView): number {
  const lowest = Math.max(0, view.byteLength - EOCD_SIZE - 0xffff);
  for (let offset = view.byteLength - EOCD_SIZE; offset >= lowest; offset--) {
    if (view.getUint32(offset, true) === EOCD) return offset;
  }
  return -1;
}

/**
 * The entries of an Office archive. Lists the central directory once, checks the declared sizes
 * against the limits and decompresses a part only when it is read.
 */
export class OfficePackage {
  readonly #bytes: Uint8Array;
  readonly #view: DataView;
  readonly #entries = new Map<string, Entry>();
  readonly #limits: OfficeLimits;

  /**
   * @param bytes - The complete file.
   * @param limits - Limits; see {@link OfficeLimits}.
   * @throws {CoreError} `LIMIT_EXCEEDED` when the file, an entry, all entries together, the entry
   *   count or a compression ratio is over a limit; `DAMAGED_FILE` when the ZIP structure is
   *   broken; `UNSUPPORTED_FILE` for encrypted entries.
   */
  constructor(bytes: Uint8Array, limits: OfficeLimits) {
    this.#bytes = bytes;
    this.#limits = limits;
    if (bytes.byteLength > limits.maxFileBytes) {
      throw exceeded(`The file is larger than ${limits.maxFileBytes} bytes`);
    }
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.#list();
  }

  #list(): void {
    const view = this.#view;
    const eocd = findEndOfCentralDirectory(view);
    if (eocd < 0) throw damaged("no ZIP central directory");
    const count = view.getUint16(eocd + 10, true);
    if (count === 0xffff || view.getUint32(eocd + 16, true) === 0xffffffff) {
      throw damaged("ZIP64 archives are not supported");
    }
    if (count > this.#limits.maxEntries) {
      throw exceeded(`The archive has more than ${this.#limits.maxEntries} entries`);
    }
    const decoder = new TextDecoder();
    let offset = view.getUint32(eocd + 16, true);
    let total = 0;
    for (let i = 0; i < count; i++) {
      if (offset + 46 > eocd || view.getUint32(offset, true) !== CENTRAL) {
        throw damaged("the central directory is truncated");
      }
      const flags = view.getUint16(offset + 8, true);
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const size = view.getUint32(offset + 24, true);
      const nameLength = view.getUint16(offset + 28, true);
      const extraLength = view.getUint16(offset + 30, true);
      const commentLength = view.getUint16(offset + 32, true);
      const localOffset = view.getUint32(offset + 42, true);
      const nameEnd = offset + 46 + nameLength;
      if (nameEnd > eocd) throw damaged("the central directory is truncated");
      const name = decoder.decode(this.#bytes.subarray(offset + 46, nameEnd));
      offset = nameEnd + extraLength + commentLength;
      if (flags & 1) {
        throw new CoreError("UNSUPPORTED_FILE", "The Office file has encrypted entries");
      }
      if (size > this.#limits.maxPartBytes) {
        throw exceeded(`The entry ${name} is larger than ${this.#limits.maxPartBytes} bytes`);
      }
      total += size;
      if (total > this.#limits.maxTotalBytes) {
        throw exceeded(`The entries are larger than ${this.#limits.maxTotalBytes} bytes together`);
      }
      if (
        size > RATIO_FLOOR &&
        size / Math.max(1, compressedSize) > this.#limits.maxCompressionRatio
      ) {
        throw exceeded(
          `The entry ${name} is compressed more than ${this.#limits.maxCompressionRatio} times`,
        );
      }
      this.#entries.set(name.replace(/^\/+/, ""), { method, compressedSize, size, localOffset });
    }
  }

  /**
   * Decompresses an entry as UTF-8 text.
   *
   * @param name - Entry path without leading slash, e.g. `word/document.xml`.
   * @returns The text, or `null` when there is no such entry.
   * @throws {CoreError} `DAMAGED_FILE` when the entry cannot be decompressed or is larger than its
   *   header says.
   */
  text(name: string): string | null {
    const entry = this.#entries.get(name);
    if (!entry) return null;
    // Never more than declared: the declared sizes were checked against the limits.
    return new TextDecoder().decode(this.#inflate(name, entry));
  }

  #inflate(name: string, entry: Entry): Uint8Array {
    const view = this.#view;
    const local = entry.localOffset;
    if (local + 30 > view.byteLength || view.getUint32(local, true) !== LOCAL) {
      throw damaged(`the entry ${name} has no local header`);
    }
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const end = start + entry.compressedSize;
    if (end > view.byteLength) throw damaged(`the entry ${name} is truncated`);
    const input = this.#bytes.subarray(start, end);
    if (entry.method === 0) {
      if (entry.compressedSize !== entry.size) throw damaged(`the entry ${name} has a wrong size`);
      return input;
    }
    if (entry.method !== 8)
      throw damaged(`the entry ${name} uses compression method ${entry.method}`);
    const out = new Uint8Array(entry.size);
    let length = 0;
    const tooLong = damaged(`the entry ${name} is larger than its header says`);
    const inflater = new Inflate((chunk) => {
      if (length + chunk.byteLength > out.byteLength) throw tooLong;
      out.set(chunk, length);
      length += chunk.byteLength;
    });
    try {
      for (let at = 0; at < input.byteLength || at === 0; at += INFLATE_CHUNK) {
        const stop = Math.min(input.byteLength, at + INFLATE_CHUNK);
        inflater.push(input.subarray(at, stop), stop === input.byteLength);
      }
    } catch (error) {
      if (error === tooLong) throw error;
      throw damaged(`the entry ${name} cannot be decompressed`);
    }
    return out.subarray(0, length);
  }
}
