// Points back at user.ts, but only with `import type`. That edge is erased at
// build time, so this is NOT a cycle — reporting it as one is a false positive
// that tools which ignore the type/value distinction produce constantly.
import type { User } from "./user.js";

const entries: string[] = [];

export function auditTrail(message: string): void {
  entries.push(`${new Date().toISOString()} ${message}`);
}

export function describe(user: User): string {
  return `${user.name} (${user.id})`;
}
