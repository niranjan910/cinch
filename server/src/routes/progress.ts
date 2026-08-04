import { Router, type Request, type Response } from "express";
import type { JobProgressEvent } from "@cinch/shared";
import { getJob, jobEvents } from "../queue/jobQueue.js";
import { paramAsString } from "../lib/requestParams.js";

export const progressRouter = Router();

progressRouter.get("/:jobId/events", (req: Request, res: Response) => {
  const jobId = paramAsString(req.params["jobId"]);
  const job = jobId ? getJob(jobId) : undefined;

  if (!jobId || !job) {
    res.status(404).json({ error: "Job not found." });
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();

  const sendEvent = (event: string, data: unknown): void => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  const onProgress = (event: JobProgressEvent): void => {
    if (event.jobId === jobId) sendEvent("progress", event);
  };

  const onFileDone = (event: { jobId: string; fileId: string }): void => {
    if (event.jobId === jobId) sendEvent("file-done", event);
  };

  const cleanup = (): void => {
    jobEvents.off("job:progress", onProgress);
    jobEvents.off("job:file-done", onFileDone);
    jobEvents.off("job:done", onJobDone);
  };

  function onJobDone(event: { jobId: string }): void {
    if (event.jobId !== jobId) return;
    sendEvent("done", event);
    cleanup();
    res.end();
  }

  jobEvents.on("job:progress", onProgress);
  jobEvents.on("job:file-done", onFileDone);
  jobEvents.on("job:done", onJobDone);

  // If the job already finished before the client connected, close out
  // immediately with a "done" event instead of hanging forever.
  if (job.status === "done") {
    sendEvent("done", { jobId });
    cleanup();
    res.end();
    return;
  }

  req.on("close", cleanup);
});
