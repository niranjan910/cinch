import express, {
  type Application,
  type ErrorRequestHandler,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import helmet from "helmet";
import { uploadRouter } from "./routes/upload.js";
import { progressRouter } from "./routes/progress.js";
import { downloadRouter } from "./routes/download.js";

/** Uploads can be slow/large; give requests a generous but finite window. */
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

export function createApp(): Application {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));

  // Global request timeout guard.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setTimeout(REQUEST_TIMEOUT_MS, () => {
      if (!res.headersSent) {
        res.status(503).json({ error: "Request timed out." });
      }
    });
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use("/api/jobs", uploadRouter);
  app.use("/api/jobs", progressRouter);
  app.use("/api/jobs", downloadRouter);

  // 404 for anything else under /api.
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found." });
  });

  // Central error handler — never leak stack traces (or any internal
  // detail) to the client.
  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    // eslint-disable-next-line no-console
    console.error(err);
    if (res.headersSent) return;
    res.status(500).json({ error: "Internal server error." });
  };
  app.use(errorHandler);

  return app;
}
