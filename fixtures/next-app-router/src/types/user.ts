/**
 * Imported with `import type` everywhere it is used.
 *
 * Every edge pointing here is erased at build time, so counting them as runtime
 * dependencies would overstate the blast radius of touching this file.
 */
export interface User {
  id: string;
  name: string;
  email: string;
}

export type UserRole = "admin" | "member";
