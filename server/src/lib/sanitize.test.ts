import { describe, expect, it } from "vitest";
import { sanitizeFilename } from "./sanitize.js";

function controlChar(code: number): string {
  return String.fromCharCode(code);
}

describe("sanitizeFilename", () => {
  it("strips POSIX path traversal and keeps only the basename", () => {
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
  });

  it("strips deeper POSIX path traversal too", () => {
    expect(sanitizeFilename("../../../foo/bar/baz.txt")).toBe("baz.txt");
  });

  it("strips Windows-style absolute paths, preserving the basename and extension", () => {
    expect(sanitizeFilename("C:\\Windows\\system32\\evil.exe")).toBe("evil.exe");
  });

  it("strips embedded null bytes", () => {
    const withNull = `evil${controlChar(0)}.png.exe`;
    const result = sanitizeFilename(withNull);
    expect(result).not.toContain(controlChar(0));
  });

  it("strips other embedded control characters", () => {
    const withControls = `report${controlChar(1)}${controlChar(7)}${controlChar(27)}.pdf`;
    const result = sanitizeFilename(withControls);
    for (let code = 0; code <= 31; code++) {
      expect(result).not.toContain(controlChar(code));
    }
  });

  it("never returns a name containing a path separator", () => {
    const result = sanitizeFilename("../../../foo/bar/baz.txt");
    expect(result).not.toMatch(/[\\/]/);
  });

  it("produces a safe, non-empty fallback name when nothing usable remains", () => {
    const result = sanitizeFilename("../../");
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toMatch(/[\\/]/);
  });

  it("preserves a normal, already-safe filename unchanged", () => {
    expect(sanitizeFilename("report-final_v2.docx")).toBe("report-final_v2.docx");
  });

  it("replaces a bare Windows reserved device name with a generated safe name", () => {
    const result = sanitizeFilename("CON.txt");
    expect(result).not.toBe("CON.txt");
    expect(result.endsWith(".txt")).toBe(true);
  });
});
