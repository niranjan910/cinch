import type { CompressionLevel, FileResult, UploadedFileMeta } from "@cinch/shared";

export interface HandlerInput {
  filePath: string;
  meta: UploadedFileMeta;
  level: CompressionLevel;
  onProgress: (percent: number, message?: string) => void;
}

/** The shape every format handler (image/pdf/office/fallback) must export as `handle`. */
export type FormatHandler = (input: HandlerInput) => Promise<FileResult>;
