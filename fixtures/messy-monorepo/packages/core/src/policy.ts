// A genuine runtime cycle with user.ts: both directions import values.
// Contrast with audit.ts, which points back at user.ts with `import type` only.
import { normalizeName } from "./user.js";

export function defaultRole(): string {
  return "member";
}

export function isReserved(name: string): boolean {
  return ["admin", "root"].includes(normalizeName(name).toLowerCase());
}
