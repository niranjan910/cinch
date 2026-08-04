import { fileTypeFromFile } from "file-type";
import AdmZip from "adm-zip";
import type { FormatCategory } from "@cinch/shared";

const IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/tiff",
  "image/gif",
]);

const PDF_MIME = "application/pdf";
const ZIP_MIME = "application/zip";

/** Top-level zip entries that only appear inside real OOXML Office documents. */
const OFFICE_DIR_PREFIXES = ["word/", "ppt/", "xl/"];

/**
 * Opens a zip-based file and checks whether it looks like an OOXML Office
 * document (docx/xlsx/pptx) rather than a plain zip archive. `file-type`
 * alone only ever reports "application/zip" for these, because the OOXML
 * formats are just zip containers under the hood — this is the extra check
 * that tells a real Office file apart from an arbitrary .zip.
 */
export function isOoxmlOfficeZip(filePath: string): boolean {
  try {
    const zip = new AdmZip(filePath);
    const entries = zip.getEntries();
    return entries.some((entry) =>
      OFFICE_DIR_PREFIXES.some((prefix) => entry.entryName.startsWith(prefix))
    );
  } catch {
    // Not a valid/readable zip — definitely not an Office file.
    return false;
  }
}

function categoryForMime(mime: string, filePath: string): FormatCategory {
  if (IMAGE_MIMES.has(mime)) return "image";
  if (mime === PDF_MIME) return "pdf";
  if (mime === ZIP_MIME && isOoxmlOfficeZip(filePath)) return "office";
  return "fallback";
}

export interface DetectedFormat {
  ext: string;
  mime: string;
  category: FormatCategory;
}

/**
 * Detects a file's real type from its magic bytes — never from its filename
 * or extension. Anything `file-type` can't identify (or that isn't one of
 * the mapped mime types) is routed to the "fallback" category rather than
 * being rejected.
 */
export async function detectFormat(filePath: string): Promise<DetectedFormat> {
  const result = await fileTypeFromFile(filePath);

  if (!result) {
    return { ext: "bin", mime: "application/octet-stream", category: "fallback" };
  }

  return {
    ext: result.ext,
    mime: result.mime,
    category: categoryForMime(result.mime, filePath),
  };
}
