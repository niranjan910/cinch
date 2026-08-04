import path from "node:path";
import { randomUUID } from "node:crypto";

/**
 * Control characters (including the null byte) that must never survive into
 * a filename. Built from character codes at runtime, rather than as a regex
 * literal containing escape sequences, so no raw control bytes ever sit
 * literally inside this source file.
 */
const CONTROL_CHAR_CODES: number[] = [];
for (let code = 0; code <= 31; code++) {
  CONTROL_CHAR_CODES.push(code); // 0x00-0x1F
}
CONTROL_CHAR_CODES.push(127); // 0x7F (DEL)

const CONTROL_CHARS_RE = new RegExp(
  `[${CONTROL_CHAR_CODES.map((code) => String.fromCharCode(code)).join("")}]`,
  "g"
);

/** Anything outside this set is replaced with an underscore. */
const UNSAFE_CHARS_RE = /[^a-zA-Z0-9._-]/g;

/** Windows reserved device names, with or without an extension. */
const WINDOWS_RESERVED_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

const MAX_STEM_LENGTH = 100;
const MAX_EXT_LENGTH = 20;

/**
 * Turns an untrusted, client-supplied filename into a safe basename.
 *
 * Strips path traversal sequences ("../"), absolute paths (POSIX or
 * Windows-drive-letter style), null bytes, and other control characters.
 * The result is always a plain basename with no directory separators, and
 * the original extension (sanitized) is preserved whenever one is present.
 */
export function sanitizeFilename(name: string): string {
  // 1. Drop null bytes and other control characters outright.
  let cleaned = name.replace(CONTROL_CHARS_RE, "");

  // 2. Normalize both possible path separators so the traversal-stripping
  //    step below works no matter which style the client used.
  cleaned = cleaned.replace(/\\/g, "/");

  // 3. Keep only the final path segment. This alone defeats "../" traversal
  //    and POSIX/Windows absolute paths, since everything before the last
  //    separator is discarded.
  const segments = cleaned.split("/").filter((segment) => segment.length > 0 && segment !== ".");
  let base = segments.length > 0 ? segments[segments.length - 1]! : "";

  // 4. Strip a bare drive-letter fragment if one somehow survived as the
  //    final segment (e.g. a lone "C:").
  base = base.replace(/^[a-zA-Z]:$/, "");

  // 5. Sanitize stem and extension independently so the extension always
  //    survives even if the stem has to be replaced.
  const ext = path.extname(base);
  const stem = ext.length > 0 ? base.slice(0, -ext.length) : base;

  const safeStem = stem
    .replace(UNSAFE_CHARS_RE, "_")
    .replace(/^\.+/, "")
    .slice(0, MAX_STEM_LENGTH);
  const safeExt = ext.replace(UNSAFE_CHARS_RE, "_").slice(0, MAX_EXT_LENGTH);

  // 6. If nothing usable remains, or the stem collides with a Windows
  //    reserved device name, fall back to a generated safe name.
  if (safeStem.length === 0 || WINDOWS_RESERVED_RE.test(safeStem)) {
    return `file_${randomUUID()}${safeExt}`;
  }

  return `${safeStem}${safeExt}`;
}
