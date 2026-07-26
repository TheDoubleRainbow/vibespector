import { auditTrail } from "./audit.js";
import { defaultRole } from "./policy.js";

export interface User {
  id: string;
  name: string;
  role: string;
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export function createUser(name: string): User {
  const user = {
    id: crypto.randomUUID(),
    name: normalizeName(name),
    role: defaultRole(),
  };
  auditTrail(`created ${user.id}`);
  return user;
}
