import { Router, type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { getJobFile } from "../queue/jobQueue.js";
import { deleteFileArtifacts } from "../lib/tempStore.js";
import { paramAsString } from "../lib/requestParams.js";

export const downloadRouter = Router();

downloadRouter.get(
  "/:jobId/files/:fileId",
  (req: Request, res: Response, next: NextFunction) => {
    const jobId = paramAsString(req.params["jobId"]);
    const fileId = paramAsString(req.params["fileId"]);

    if (!jobId || !fileId) {
      res.status(400).json({ error: "jobId and fileId are required." });
      return;
    }

    const fileState = getJobFile(jobId, fileId);
    if (!fileState) {
      res.status(404).json({ error: "File not found." });
      return;
    }

    if (fileState.status !== "done" || !fileState.result) {
      res.status(409).json({ error: `File is not ready yet (status: ${fileState.status}).` });
      return;
    }

    const outputPath = fileState.result.outputPath;
    const downloadName = fileState.meta.sanitizedName || path.basename(outputPath);

    // Delete this file's temp artifacts only once the download has actually
    // finished streaming successfully — siblings in the same job/batch may
    // not have been downloaded yet, so we never touch the whole job folder
    // here.
    res.on("finish", () => {
      void deleteFileArtifacts(jobId, fileId);
    });

    res.download(outputPath, downloadName, (err) => {
      if (err && !res.headersSent) {
        next(err);
      }
    });
  }
);
