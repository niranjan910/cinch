import { createServer } from "node:http";
import { createApp } from "./app.js";
import { ensureTempDir, startCleanupSweep, stopCleanupSweep } from "./lib/tempStore.js";

async function main(): Promise<void> {
  await ensureTempDir();
  startCleanupSweep();

  const port = Number(process.env["PORT"] ?? 8787);
  const app = createApp();
  const server = createServer(app);

  server.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`Cinch server listening on port ${port}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;

    // eslint-disable-next-line no-console
    console.log(`Received ${signal}, shutting down gracefully...`);

    stopCleanupSweep();

    server.close((err) => {
      if (err) {
        // eslint-disable-next-line no-console
        console.error("Error while closing server:", err);
        process.exitCode = 1;
      }
      process.exit();
    });

    // Force-exit if connections don't drain in time.
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  console.error("Fatal error during startup:", err);
  process.exit(1);
});
