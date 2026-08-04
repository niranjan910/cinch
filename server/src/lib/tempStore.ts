import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const DEFAULT_TTL_MINUTES = 60;
/** How often the background sweep checks for expired job folders. */
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

function resolveTempDir(): string {
  const fromEnv = process.env["TEMP_DIR"];
  if (fromEnv && fromEnv.trim().length > 0) {
    return path.resolve(fromEnv);
  }
  return path.join(os.tmpdir(), "cinch");
}

/**
 * Root directory every temp file this app creates must live under. Computed
 * once at module load so the whole process agrees on one location; the
 * cleanup sweep only ever looks inside this directory.
 */
export const TEMP_DIR = resolveTempDir();

function ttlMinutes(): number {
  const raw = process.env["TTL_MINUTES"];
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TTL_MINUTES;
}

function jobDir(jobId: string): string {
  return path.join(TEMP_DIR, jobId);
}

function normalizeExt(ext: string): string {
  return ext.startsWith(".") ? ext : `.${ext}`;
}

/** Creates TEMP_DIR itself if it doesn't already exist. */
export async function ensureTempDir(): Promise<void> {
  await fs.mkdir(TEMP_DIR, { recursive: true });
}

/** Creates (if needed) and returns the per-job folder for `jobId`. */
export async function ensureJobDir(jobId: string): Promise<string> {
  const dir = jobDir(jobId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/** Absolute path an uploaded file for (jobId, fileId) should be streamed to. */
export function pathForUpload(jobId: string, fileId: string, ext: string): string {
  return path.join(jobDir(jobId), `${fileId}.input${normalizeExt(ext)}`);
}

/** Absolute path the handler for (jobId, fileId) should write its output to. */
export function pathForOutput(jobId: string, fileId: string, ext: string): string {
  return path.join(jobDir(jobId), `${fileId}.output${normalizeExt(ext)}`);
}

/** Deletes every temp file belonging to a job (its whole folder, recursively). */
export async function deleteJobFiles(jobId: string): Promise<void> {
  await fs.rm(jobDir(jobId), { recursive: true, force: true });
}

/**
 * Deletes just the temp artifacts (input + output) for a single file within
 * a job, leaving the rest of the job's folder — and any sibling files that
 * haven't been downloaded yet — untouched.
 */
export async function deleteFileArtifacts(jobId: string, fileId: string): Promise<void> {
  const dir = jobDir(jobId);
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return; // job dir already gone; nothing to do
  }

  await Promise.all(
    entries
      .filter((entry) => entry.startsWith(`${fileId}.`))
      .map((entry) => fs.rm(path.join(dir, entry), { force: true }))
  );
}

async function sweepOnce(): Promise<void> {
  const cutoff = Date.now() - ttlMinutes() * 60 * 1000;

  let entries: string[];
  try {
    entries = await fs.readdir(TEMP_DIR);
  } catch {
    return; // TEMP_DIR doesn't exist yet; nothing to sweep
  }

  await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(TEMP_DIR, entry);
      try {
        const stat = await fs.stat(entryPath);
        if (stat.mtimeMs < cutoff) {
          await fs.rm(entryPath, { recursive: true, force: true });
        }
      } catch {
        // Lost a race with another delete; nothing to do.
      }
    })
  );
}

let sweepHandle: NodeJS.Timeout | null = null;

/** Starts the periodic TTL sweep. Idempotent — safe to call more than once. */
export function startCleanupSweep(): void {
  if (sweepHandle) return;
  sweepHandle = setInterval(() => {
    void sweepOnce();
  }, SWEEP_INTERVAL_MS);
  sweepHandle.unref();
}

/** Stops the periodic TTL sweep. Used by graceful shutdown and by tests. */
export function stopCleanupSweep(): void {
  if (sweepHandle) {
    clearInterval(sweepHandle);
    sweepHandle = null;
  }
}

/** Exposed only so tests can trigger a sweep synchronously without waiting on the timer. */
export const __testing = { sweepOnce };
