import { unzipSync } from "fflate";
import { DEFAULT_PACKAGE_LIMITS, type PackageLimits } from "../ooxml/zipLimits";
import { XlsxRenderError } from "./errors";

export { DEFAULT_PACKAGE_LIMITS, type PackageLimits };

// Pictures, printer settings, VBA projects and the like are not needed to show cell content.
const XML_PART = /\.(?:xml|rels)$/i;

function tooLarge(): XlsxRenderError {
  return new XlsxRenderError("too-large", "The workbook is too large to open in the browser.");
}

/**
 * Extracts the XML parts of an XLSX archive as text.
 *
 * Only `.xml` and `.rels` entries are decompressed. Sizes are checked against the declared
 * sizes before decompressing and against the real sizes afterwards.
 *
 * @param bytes - The complete file contents.
 * @param limits - Size limits; defaults to {@link DEFAULT_PACKAGE_LIMITS}.
 * @returns Part path (without leading slash, e.g. `xl/workbook.xml`) → XML text.
 * @throws {XlsxRenderError} `too-large` when a limit is exceeded, `corrupt` when the archive
 *   cannot be decompressed.
 */
export function readXlsxPackage(
  bytes: Uint8Array,
  limits: PackageLimits = DEFAULT_PACKAGE_LIMITS,
): Map<string, string> {
  let declaredTotal = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (file) => {
        if (!XML_PART.test(file.name)) return false;
        declaredTotal += file.originalSize;
        if (file.originalSize > limits.maxPartBytes || declaredTotal > limits.maxTotalBytes) {
          throw tooLarge();
        }
        return true;
      },
    });
  } catch (cause) {
    if (cause instanceof XlsxRenderError) throw cause;
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new XlsxRenderError("corrupt", `The workbook archive could not be read: ${detail}`, {
      cause,
    });
  }

  const decoder = new TextDecoder();
  const parts = new Map<string, string>();
  let total = 0;
  for (const [name, data] of Object.entries(entries)) {
    total += data.length;
    if (data.length > limits.maxPartBytes || total > limits.maxTotalBytes) throw tooLarge();
    parts.set(name.replace(/^\/+/, ""), decoder.decode(data));
  }
  return parts;
}
