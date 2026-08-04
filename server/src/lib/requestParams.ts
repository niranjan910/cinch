/**
 * Express route params can technically be `string | string[]` (repeated
 * param segments). Every route in this app uses simple single-value params,
 * so this normalizes to a plain `string | undefined`.
 */
export function paramAsString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}
