import { makePassthroughHandler } from "./passthroughStub.js";
import type { FormatHandler } from "./types.js";

/** Stage 1 stub: passthrough copy only. Real Office compression lands in a later stage. */
export const handle: FormatHandler = makePassthroughHandler("office");
