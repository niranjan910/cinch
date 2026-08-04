import type { FormatCategory } from "@cinch/shared";
import type { FormatHandler } from "../handlers/types.js";
import { handle as handleImage } from "../handlers/image.js";
import { handle as handlePdf } from "../handlers/pdf.js";
import { handle as handleOffice } from "../handlers/office.js";
import { handle as handleFallback } from "../handlers/fallback.js";

/**
 * Object-literal dispatch table (not a switch) so adding a new format is a
 * one-line addition: implement handlers/<name>.ts exporting `handle`, then
 * add one entry here.
 */
const handlerTable: Record<FormatCategory, FormatHandler> = {
  image: handleImage,
  pdf: handlePdf,
  office: handleOffice,
  fallback: handleFallback,
};

export function routeToHandler(category: FormatCategory): FormatHandler {
  return handlerTable[category];
}
