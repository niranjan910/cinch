/**
 * Shared types for Cinch. These are used by both the server and (in later
 * stages) the client, so nothing in here should depend on Node.js or DOM
 * globals.
 */

/** How aggressively a file should be compressed. */
export type CompressionLevel = "light" | "balanced" | "aggressive";

/** Broad family of format a file has been routed into. */
export type FormatCategory = "image" | "pdf" | "office" | "fallback";

/** Lifecycle state of a job or an individual file within a job. */
export type JobStatus = "queued" | "processing" | "done" | "error";

/** Metadata captured for a single uploaded file once it is on disk. */
export interface UploadedFileMeta {
  /** Unique id for this file within its job. */
  id: string;
  /** The filename as supplied by the client, before sanitization. */
  originalName: string;
  /** The filename after sanitize.ts has stripped anything dangerous. */
  sanitizedName: string;
  /** Size of the uploaded file in bytes. */
  sizeBytes: number;
  /** MIME type detected from magic bytes (not from the client / extension). */
  detectedMime: string;
  /** Format family the file was routed into. */
  category: FormatCategory;
  /** Absolute path to the file's temporary location on disk. */
  tempPath: string;
}

/** Result of running a (stub or real) handler against one file. */
export interface FileResult {
  /** Id of the file this result belongs to (matches UploadedFileMeta.id). */
  id: string;
  originalSizeBytes: number;
  compressedSizeBytes: number;
  /** Absolute path to the produced output file. */
  outputPath: string;
  /** Human-readable note, e.g. "already optimal" or "not yet implemented". */
  note: string;
  status: JobStatus;
}

/** A single progress update, broadcast over SSE. */
export interface JobProgressEvent {
  jobId: string;
  fileId: string;
  status: JobStatus;
  /** 0-100 */
  percent: number;
  message?: string;
}

/** Tunable knobs applied at a given compression level. */
export interface CompressionLevelSetting {
  imageQuality: number;
  pdfDpi: number;
  officeQuality: number;
}

/** Compression tuning per level, keyed by CompressionLevel. */
export type CompressionLevelSettings = Record<
  CompressionLevel,
  CompressionLevelSetting
>;

export const COMPRESSION_LEVEL_SETTINGS: CompressionLevelSettings = {
  light: { imageQuality: 90, pdfDpi: 200, officeQuality: 85 },
  balanced: { imageQuality: 75, pdfDpi: 150, officeQuality: 70 },
  aggressive: { imageQuality: 55, pdfDpi: 96, officeQuality: 55 },
};
