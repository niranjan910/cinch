import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import PQueue from "p-queue";
import type {
  CompressionLevel,
  FileResult,
  JobProgressEvent,
  JobStatus,
  UploadedFileMeta,
} from "@cinch/shared";
import { routeToHandler } from "../router/formatRouter.js";

export interface JobFileState {
  meta: UploadedFileMeta;
  status: JobStatus;
  percent: number;
  result: FileResult | undefined;
  error: string | undefined;
}

interface Job {
  id: string;
  level: CompressionLevel;
  status: JobStatus;
  createdAt: number;
  files: Map<string, JobFileState>;
}

export interface JobFileSnapshot {
  id: string;
  status: JobStatus;
  percent: number;
  result: FileResult | undefined;
  error: string | undefined;
}

export interface JobSnapshot {
  id: string;
  level: CompressionLevel;
  status: JobStatus;
  files: JobFileSnapshot[];
}

function queueConcurrency(): number {
  const raw = process.env["QUEUE_CONCURRENCY"];
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 2;
}

/**
 * Fires "job:progress" (JobProgressEvent), "job:file-done"
 * ({ jobId, fileId, result? , error? }), and "job:done" ({ jobId }).
 * routes/progress.ts subscribes to this to drive its SSE stream.
 */
export const jobEvents = new EventEmitter();

const jobs = new Map<string, Job>();
const queue = new PQueue({ concurrency: queueConcurrency() });

function emitProgress(
  jobId: string,
  fileId: string,
  status: JobStatus,
  percent: number,
  message?: string
): void {
  const event: JobProgressEvent =
    message === undefined
      ? { jobId, fileId, status, percent }
      : { jobId, fileId, status, percent, message };
  jobEvents.emit("job:progress", event);
}

async function processFile(job: Job, meta: UploadedFileMeta): Promise<void> {
  const state = job.files.get(meta.id);
  if (!state) return;

  state.status = "processing";
  emitProgress(job.id, meta.id, "processing", 0);

  const handler = routeToHandler(meta.category);

  try {
    const result = await handler({
      filePath: meta.tempPath,
      meta,
      level: job.level,
      onProgress: (percent, message) => {
        state.percent = percent;
        emitProgress(job.id, meta.id, "processing", percent, message);
      },
    });

    state.status = result.status;
    state.percent = 100;
    state.result = result;

    emitProgress(job.id, meta.id, result.status, 100, result.note);
    jobEvents.emit("job:file-done", { jobId: job.id, fileId: meta.id, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    state.status = "error";
    state.error = message;

    emitProgress(job.id, meta.id, "error", state.percent, message);
    jobEvents.emit("job:file-done", { jobId: job.id, fileId: meta.id, error: message });
  }
}

/**
 * Enqueues one upload batch (a job) of N files for processing.
 *
 * `jobId` is normally left unset, in which case a fresh id is minted here —
 * matching the documented two-argument call shape. The upload route passes
 * a pre-minted id as the third argument because multer must stream files to
 * disk under their final job folder *while the multipart body is still
 * being parsed*, i.e. before this function can build+return a fresh id; see
 * README "Deviations" for the full explanation.
 */
export function enqueueJob(
  files: UploadedFileMeta[],
  level: CompressionLevel,
  jobId: string = randomUUID()
): { jobId: string } {
  const fileStates = new Map<string, JobFileState>();
  for (const meta of files) {
    fileStates.set(meta.id, { meta, status: "queued", percent: 0, result: undefined, error: undefined });
  }

  const job: Job = {
    id: jobId,
    level,
    status: files.length > 0 ? "processing" : "done",
    createdAt: Date.now(),
    files: fileStates,
  };
  jobs.set(jobId, job);

  const tasks = files.map((meta) => queue.add(() => processFile(job, meta)));

  void Promise.allSettled(tasks).then(() => {
    job.status = "done";
    jobEvents.emit("job:done", { jobId: job.id });
  });

  return { jobId };
}

export function getJob(jobId: string): JobSnapshot | undefined {
  const job = jobs.get(jobId);
  if (!job) return undefined;

  return {
    id: job.id,
    level: job.level,
    status: job.status,
    files: Array.from(job.files.values()).map((f) => ({
      id: f.meta.id,
      status: f.status,
      percent: f.percent,
      result: f.result,
      error: f.error,
    })),
  };
}

/** Direct lookup of a single file's state within a job (used by the download route). */
export function getJobFile(jobId: string, fileId: string): JobFileState | undefined {
  return jobs.get(jobId)?.files.get(fileId);
}
