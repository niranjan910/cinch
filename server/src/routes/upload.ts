import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { CompressionLevel, UploadedFileMeta } from "@cinch/shared";
import { detectFormat } from "../lib/magicBytes.js";
import { sanitizeFilename } from "../lib/sanitize.js";
import { ensureJobDir, pathForUpload } from "../lib/tempStore.js";
import { enqueueJob } from "../queue/jobQueue.js";

function maxFileSizeBytes(): number {
  const raw = process.env["MAX_FILE_SIZE_MB"];
  const parsed = raw ? Number(raw) : NaN;
  const mb = Number.isFinite(parsed) && parsed > 0 ? parsed : 100;
  return mb * 1024 * 1024;
}

function maxFilesPerBatch(): number {
  const raw = process.env["MAX_FILES_PER_BATCH"];
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 20;
}

const VALID_LEVELS: readonly CompressionLevel[] = ["light", "balanced", "aggressive"];

function parseLevel(raw: unknown): CompressionLevel {
  if (typeof raw === "string" && (VALID_LEVELS as readonly string[]).includes(raw)) {
    return raw as CompressionLevel;
  }
  return "balanced";
}

interface CinchRequest extends Request {
  cinchJobId?: string;
}

interface CinchMulterFile extends Express.Multer.File {
  cinchFileId?: string;
  cinchSanitizedName?: string;
}

/** Assigns the job id up front, before multer streams any bytes to disk. */
function assignJobId(req: CinchRequest, _res: Response, next: NextFunction): void {
  req.cinchJobId = randomUUID();
  next();
}

/**
 * Fast-fails on a grossly oversized request before multer even starts
 * parsing the multipart stream — a global cap in addition to (not instead
 * of) multer's own per-file / per-batch limits below.
 */
function enforceGlobalBodyCap(req: Request, res: Response, next: NextFunction): void {
  const contentLength = Number(req.headers["content-length"] ?? 0);
  const cap = maxFileSizeBytes() * maxFilesPerBatch();
  if (Number.isFinite(contentLength) && contentLength > cap) {
    res.status(400).json({ error: "Request body exceeds the maximum allowed upload size." });
    return;
  }
  next();
}

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const jobId = (req as CinchRequest).cinchJobId;
    if (!jobId) {
      cb(new Error("Missing job id"), "");
      return;
    }
    ensureJobDir(jobId)
      .then((dir) => cb(null, dir))
      .catch((err: unknown) => cb(err instanceof Error ? err : new Error(String(err)), ""));
  },
  filename: (req, file, cb) => {
    const jobId = (req as CinchRequest).cinchJobId;
    if (!jobId) {
      cb(new Error("Missing job id"), "");
      return;
    }
    const fileId = randomUUID();
    const sanitizedName = sanitizeFilename(file.originalname);
    const ext = path.extname(sanitizedName) || ".bin";

    (file as CinchMulterFile).cinchFileId = fileId;
    (file as CinchMulterFile).cinchSanitizedName = sanitizedName;

    cb(null, path.basename(pathForUpload(jobId, fileId, ext)));
  },
});

function buildUpload(): multer.Multer {
  return multer({
    storage,
    limits: {
      fileSize: maxFileSizeBytes(),
      files: maxFilesPerBatch(),
    },
  });
}

export const uploadRouter = Router();

uploadRouter.post(
  "/",
  assignJobId,
  enforceGlobalBodyCap,
  (req: Request, res: Response, next: NextFunction) => {
    buildUpload().array("files", maxFilesPerBatch())(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          res.status(400).json({ error: err.message });
          return;
        }
        next(err);
        return;
      }
      next();
    });
  },
  async (req: CinchRequest, res: Response, next: NextFunction) => {
    try {
      const files = (req.files as CinchMulterFile[] | undefined) ?? [];

      if (files.length === 0) {
        res.status(400).json({ error: "No files were uploaded." });
        return;
      }

      const jobId = req.cinchJobId;
      if (!jobId) {
        res.status(500).json({ error: "Internal server error." });
        return;
      }

      const level = parseLevel((req.body as Record<string, unknown> | undefined)?.["level"]);

      const metas: UploadedFileMeta[] = [];
      for (const file of files) {
        const fileId = file.cinchFileId;
        const sanitizedName = file.cinchSanitizedName;
        if (!fileId || !sanitizedName) {
          continue; // should never happen; storage.filename always sets these
        }

        const detected = await detectFormat(file.path);

        metas.push({
          id: fileId,
          originalName: file.originalname,
          sanitizedName,
          sizeBytes: file.size,
          detectedMime: detected.mime,
          category: detected.category,
          tempPath: file.path,
        });
      }

      const { jobId: queuedJobId } = enqueueJob(metas, level, jobId);

      res.status(202).json({ jobId: queuedJobId });
    } catch (err) {
      next(err);
    }
  }
);
