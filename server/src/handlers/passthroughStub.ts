import fs from "node:fs/promises";
import path from "node:path";
import type { FileResult } from "@cinch/shared";
import type { FormatHandler, HandlerInput } from "./types.js";

/**
 * Stage 1 has no real compression logic yet. Every category's handler is a
 * thin wrapper around this same passthrough stub: it reports progress from
 * 0 to 100 and copies the input file byte-for-byte to the output path,
 * unchanged. Compressed size equals original size — that's expected for
 * this stage.
 */
export function makePassthroughHandler(categoryLabel: string): FormatHandler {
  return async function handle(input: HandlerInput): Promise<FileResult> {
    const { filePath, meta, onProgress } = input;
    const outputPath = outputPathFor(input);

    onProgress(0, `${categoryLabel}: queued for passthrough copy`);
    onProgress(50, `${categoryLabel}: copying file (stub — no compression yet)`);

    await fs.copyFile(filePath, outputPath);

    const { size } = await fs.stat(outputPath);

    onProgress(100, `${categoryLabel}: passthrough copy complete`);

    return {
      id: meta.id,
      originalSizeBytes: meta.sizeBytes,
      compressedSizeBytes: size,
      outputPath,
      note: `${categoryLabel} handler not yet implemented — lands in a later build stage`,
      status: "done",
    };
  };
}

function outputPathFor(input: HandlerInput): string {
  const dir = path.dirname(input.filePath);
  const ext = path.extname(input.filePath);
  return path.join(dir, `${input.meta.id}.output${ext}`);
}
