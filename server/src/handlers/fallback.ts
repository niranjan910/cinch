import { makePassthroughHandler } from "./passthroughStub.js";
import type { FormatHandler } from "./types.js";

/** Stage 1 stub: passthrough copy only, for any format we don't recognize at all. */
export const handle: FormatHandler = makePassthroughHandler("fallback");
