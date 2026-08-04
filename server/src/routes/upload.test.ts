import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import fs from "node:fs/promises";
import path from "node:path";
import { createApp } from "../app.js";
import { ensureTempDir, TEMP_DIR } from "../lib/tempStore.js";

describe("POST /api/jobs", () => {
  const app = createApp();
  const createdJobDirs: string[] = [];

  beforeAll(async () => {
    await ensureTempDir();
  });

  afterAll(async () => {
    await Promise.all(createdJobDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
  });

  it("accepts a real tiny file and returns 202 + jobId, with the file actually landing under TEMP_DIR", async () => {
    // A tiny-but-real PNG: signature + a trivial IHDR chunk. Enough for
    // file-type / detectFormat to do their job without needing a fully
    // valid image (that's covered separately in magicBytes.test.ts).
    const tinyPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52,
    ]);

    const response = await request(app)
      .post("/api/jobs")
      .field("level", "balanced")
      .attach("files", tinyPng, "tiny.png")
      .expect(202);

    expect(response.body).toHaveProperty("jobId");
    expect(typeof response.body.jobId).toBe("string");

    const jobId: string = response.body.jobId;
    const jobDir = path.join(TEMP_DIR, jobId);
    createdJobDirs.push(jobDir);

    const entries = await fs.readdir(jobDir);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some((entry) => entry.endsWith(".input.png"))).toBe(true);
  });

  it("routes an unrecognized file format to fallback instead of rejecting it", async () => {
    const junk = Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01, 0x02, 0x03]);

    const response = await request(app)
      .post("/api/jobs")
      .field("level", "light")
      .attach("files", junk, "mystery.bin")
      .expect(202);

    expect(response.body).toHaveProperty("jobId");
    createdJobDirs.push(path.join(TEMP_DIR, response.body.jobId));
  });

  it("rejects a batch with zero files with a 400", async () => {
    await request(app).post("/api/jobs").field("level", "balanced").expect(400);
  });
});
