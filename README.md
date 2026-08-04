# Cinch

Self-hosted, no-account file compression web app (images / PDF / Office
documents today, more formats later). Everything runs on your own machine or
server — no accounts, no third-party upload of your files.

**Project status: Stage 1 of 7 (backend skeleton) — compression handlers are
stubs that pass files through unchanged.**

This stage wires up the whole backend pipeline (upload → magic-byte format
detection → in-memory job queue → per-format handler dispatch → SSE progress
→ download) with every handler doing a byte-for-byte passthrough copy. No
real compression happens yet, and there is no frontend yet.

## Requirements

- Node.js 20.x
- npm 10+ (npm workspaces)

## Local setup

```bash
npm install
npm run dev
```

`npm run dev` starts only the server (the client workspace is a placeholder
until a later stage). The API listens on `http://localhost:8787` by default.

Other root scripts:

```bash
npm run build       # builds shared, then server, to dist/
npm run test         # runs the server's Vitest suite
npm run typecheck    # strict-mode typecheck of shared, then server
```

## Configuration

Copy `.env.example` to `.env` and adjust as needed. Every variable has a
built-in default, so the app runs correctly even with no `.env` file at all
(e.g. via `node --env-file=.env server/dist/index.js`, a process manager, or
plain shell exports — nothing in this stage requires a `dotenv`-style
dependency to load the file automatically).

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | Port the HTTP server listens on. |
| `TEMP_DIR` | `<os.tmpdir()>/cinch` | Root directory for all temp upload/output files. Every temp file this app creates lives under here. |
| `TTL_MINUTES` | `60` | How long a job's temp folder may sit unclaimed before the background sweep deletes it. |
| `MAX_FILE_SIZE_MB` | `100` | Maximum size accepted for a single uploaded file. |
| `MAX_FILES_PER_BATCH` | `20` | Maximum number of files accepted in one upload batch (one job). |
| `QUEUE_CONCURRENCY` | `2` | Number of files the in-memory job queue processes at once. |

## API (Stage 1)

- `POST /api/jobs` — multipart upload (`files` field, repeatable; optional
  `level` field: `light` \| `balanced` \| `aggressive`, default `balanced`).
  Streams straight to disk (never buffered in memory). Responds `202` with
  `{ "jobId": "..." }`. Only rejects with `400` on a multer limit violation
  (file too large / too many files) or zero files — an unrecognized format
  is routed to the `fallback` handler rather than rejected.
- `GET /api/jobs/:jobId/events` — Server-Sent Events stream of progress for
  that job (`progress`, `file-done`, `done` events), no polling.
- `GET /api/jobs/:jobId/files/:fileId` — streams a finished file's output.
  Once the download finishes successfully, that file's temp artifacts are
  deleted (siblings in the same batch are left alone).

## Project layout

```
cinch/
  shared/   @cinch/shared   — cross-package TypeScript types (no runtime code Node.js needs)
  server/   @cinch/server   — Express API, upload/queue/handler pipeline
  client/   @cinch/client   — placeholder only; built in a later stage
```

## Dependency licenses (Stage 1)

Everything installed so far is MIT or Apache-2.0 — no AGPL/GPL/copyleft
dependency has been introduced in this stage.

| Package | Version | License | Used for |
|---|---|---|---|
| [express](https://www.npmjs.com/package/express) | ^5.2.1 | MIT | HTTP server / routing |
| [multer](https://www.npmjs.com/package/multer) | ^2.2.0 | MIT | Streaming multipart upload straight to disk |
| [file-type](https://www.npmjs.com/package/file-type) | ^22.0.1 | MIT | Magic-byte format detection |
| [adm-zip](https://www.npmjs.com/package/adm-zip) | ^0.6.0 | MIT | Opening OOXML (docx/xlsx/pptx) zip containers to confirm they're real Office files |
| [p-queue](https://www.npmjs.com/package/p-queue) | ^9.3.3 | MIT | In-memory, concurrency-limited job queue |
| [helmet](https://www.npmjs.com/package/helmet) | ^8.3.0 | MIT | Security response headers |
| [typescript](https://www.npmjs.com/package/typescript) | ^7.0.2 | Apache-2.0 | Strict-mode compiler, used across every package |
| [vitest](https://www.npmjs.com/package/vitest) | ^4.1.10 | MIT | Test runner |
| [supertest](https://www.npmjs.com/package/supertest) | ^7.2.2 | MIT | HTTP integration testing |
| [tsx](https://www.npmjs.com/package/tsx) | ^4.23.5 | MIT | Runs TypeScript directly for `npm run dev` (no separate build step needed in dev) |
| `@types/node`, `@types/express`, `@types/multer`, `@types/supertest`, `@types/adm-zip` | latest | MIT | Type declarations only (dev-time, not shipped) |

Every one of the above was verified MIT or Apache-2.0 against its published
npm registry `license` field at install time. If any future addition to this
project is anything other than MIT / Apache-2.0 / BSD, that must be flagged
explicitly before it's added — see the AGPL note below for how that
conversation should be recorded.

### Planned dependencies (not installed yet)

- **PDF compression (a later stage) will use `mupdf-js`, which is
  AGPL-licensed.** This conflicts with the project's stated "no AGPL" rule.
  The user has already been told this explicitly and has chosen to use it
  anyway for the PDF handler stage. This decision is recorded here so it
  isn't forgotten or silently reversed — it is **not** installed in Stage 1
  and isn't needed until the PDF compression stage.

## Testing

```bash
npm run test -w server
```

- `server/src/lib/sanitize.test.ts` — path traversal, absolute paths, and
  embedded control/null bytes.
- `server/src/lib/magicBytes.test.ts` — builds a real, minimal, valid 1x1
  PNG and a real, minimal, valid PDF from scratch inside the test (no
  mocked fixtures), and asserts detection is byte-based, not
  extension-based (a PNG renamed to `.txt` is still detected as an image).
  Also covers the OOXML-zip-vs-plain-zip office detection helper.
- `server/src/routes/upload.test.ts` — a supertest integration test that
  posts a real tiny file to `POST /api/jobs` and asserts both the `202` +
  `jobId` response and that the file actually landed under `TEMP_DIR`.
