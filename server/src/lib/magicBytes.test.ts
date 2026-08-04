import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import AdmZip from "adm-zip";
import { detectFormat, isOoxmlOfficeZip } from "./magicBytes.js";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Standard CRC-32 (as used by PNG chunks), computed from scratch — no dependency needed. */
function crc32(buf: Buffer): number {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }

  let crc = 0xffffffff;
  for (const byte of buf) {
    const tableEntry = table[(crc ^ byte) & 0xff]!;
    crc = tableEntry ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

/** Builds a genuinely valid, minimal 1x1 truecolor PNG (signature + IHDR + IDAT + IEND). */
function buildMinimalPng(): Buffer {
  const signature = Buffer.from(PNG_SIGNATURE);

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(1, 0); // width
  ihdrData.writeUInt32BE(1, 4); // height
  ihdrData.writeUInt8(8, 8); // bit depth
  ihdrData.writeUInt8(2, 9); // color type: truecolor (RGB)
  ihdrData.writeUInt8(0, 10); // compression method
  ihdrData.writeUInt8(0, 11); // filter method
  ihdrData.writeUInt8(0, 12); // interlace method
  const ihdr = pngChunk("IHDR", ihdrData);

  // One scanline: filter-type byte (0 = none) + a single RGB pixel.
  const rawScanline = Buffer.from([0x00, 0xff, 0x00, 0x00]);
  const idat = pngChunk("IDAT", zlib.deflateSync(rawScanline));

  const iend = pngChunk("IEND", Buffer.alloc(0));

  return Buffer.concat([signature, ihdr, idat, iend]);
}

/** Builds a real, tiny, syntactically valid one-page PDF with correct xref offsets. */
function buildMinimalPdf(): Buffer {
  const parts: string[] = [];
  const offsets: number[] = [];
  let cursor = 0;

  const push = (text: string): void => {
    parts.push(text);
    cursor += Buffer.byteLength(text, "latin1");
  };

  push("%PDF-1.4\n");

  offsets[1] = cursor;
  push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  offsets[2] = cursor;
  push("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  offsets[3] = cursor;
  push(
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>\nendobj\n"
  );

  const xrefOffset = cursor;
  const objectCount = 4;
  let xref = `xref\n0 ${objectCount}\n0000000000 65535 f \n`;
  for (let i = 1; i < objectCount; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  push(xref);

  push(`trailer\n<< /Size ${objectCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  return Buffer.from(parts.join(""), "latin1");
}

describe("detectFormat", () => {
  let tmpDir: string;
  let pngPath: string;
  let pdfPath: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cinch-magic-test-"));
    pngPath = path.join(tmpDir, "sample.png");
    pdfPath = path.join(tmpDir, "sample.pdf");
    await fs.writeFile(pngPath, buildMinimalPng());
    await fs.writeFile(pdfPath, buildMinimalPdf());
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("identifies a real 1x1 PNG from its magic bytes", async () => {
    const result = await detectFormat(pngPath);
    expect(result.category).toBe("image");
    expect(result.mime).toBe("image/png");
    expect(result.ext).toBe("png");
  });

  it("identifies a real minimal PDF from its magic bytes", async () => {
    const result = await detectFormat(pdfPath);
    expect(result.category).toBe("pdf");
    expect(result.mime).toBe("application/pdf");
    expect(result.ext).toBe("pdf");
  });

  it("still detects the PNG as an image after renaming it to .txt (proves detection is magic-byte, not extension, based)", async () => {
    const renamedPath = path.join(tmpDir, "sample-renamed.txt");
    await fs.copyFile(pngPath, renamedPath);

    const result = await detectFormat(renamedPath);

    expect(result.category).toBe("image");
    expect(result.mime).toBe("image/png");
  });

  it("routes an unrecognized file to the fallback category instead of throwing", async () => {
    const junkPath = path.join(tmpDir, "junk.dat");
    await fs.writeFile(junkPath, Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04]));

    const result = await detectFormat(junkPath);

    expect(result.category).toBe("fallback");
  });
});

describe("isOoxmlOfficeZip", () => {
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cinch-office-test-"));
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("recognizes a zip containing a word/ entry as an OOXML office file", async () => {
    const zip = new AdmZip();
    zip.addFile("word/document.xml", Buffer.from("<xml/>"));
    zip.addFile("[Content_Types].xml", Buffer.from("<xml/>"));
    const docxPath = path.join(tmpDir, "fake.docx");
    zip.writeZip(docxPath);

    expect(isOoxmlOfficeZip(docxPath)).toBe(true);

    const result = await detectFormat(docxPath);
    expect(result.category).toBe("office");
  });

  it("does not treat a plain zip (no word/ppt/xl entries) as an office file", async () => {
    const zip = new AdmZip();
    zip.addFile("readme.txt", Buffer.from("hello"));
    const plainZipPath = path.join(tmpDir, "plain.zip");
    zip.writeZip(plainZipPath);

    expect(isOoxmlOfficeZip(plainZipPath)).toBe(false);

    const result = await detectFormat(plainZipPath);
    expect(result.category).toBe("fallback");
  });
});
