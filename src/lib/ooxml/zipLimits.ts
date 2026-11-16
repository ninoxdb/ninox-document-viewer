import { unzipSync } from "fflate";

/** Size limits for the parts of an Office archive, in uncompressed bytes. */
export interface PackageLimits {
  /** Largest single part. */
  maxPartBytes: number;
  /** All extracted parts together. */
  maxTotalBytes: number;
}

/**
 * Limits that keep a hostile archive (a "ZIP bomb") from exhausting browser memory while still
 * opening files far larger than the viewer can lay out.
 */
export const DEFAULT_PACKAGE_LIMITS: PackageLimits = {
  maxPartBytes: 128 * 1024 * 1024,
  maxTotalBytes: 384 * 1024 * 1024,
};

/**
 * Checks the uncompressed sizes a ZIP archive declares in its central directory, without
 * decompressing anything. Sizes exactly at a limit are accepted.
 *
 * @param bytes - The complete file contents.
 * @param limits - Size limits; defaults to {@link DEFAULT_PACKAGE_LIMITS}.
 * @returns `true` if one entry or all entries together declare more than the limits; `false`
 *   otherwise, including for input that is not a readable ZIP archive.
 */
export function exceedsZipLimits(
  bytes: Uint8Array,
  limits: PackageLimits = DEFAULT_PACKAGE_LIMITS,
): boolean {
  let total = 0;
  let exceeded = false;
  try {
    // The filter sees every central-directory entry; refusing all of them decompresses nothing.
    unzipSync(bytes, {
      filter: (file) => {
        total += file.originalSize;
        if (file.originalSize > limits.maxPartBytes || total > limits.maxTotalBytes)
          exceeded = true;
        return false;
      },
    });
  } catch {
    // Not a ZIP archive: the renderer reports that itself.
  }
  return exceeded;
}
