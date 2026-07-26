"use server";

// Server actions. Imported by a *client* component, which makes the resulting
// edge an RPC rather than a bundle dependency — the single case a plain module
// graph gets most wrong.
import type { User } from "@/types/user";

export async function saveUser(user: User): Promise<{ ok: boolean }> {
  return { ok: Boolean(user.id) };
}

// Exported, never called from anywhere. A real unused export, but reaching it
// requires understanding that `saveUser` next door *is* used.
export async function deleteUser(id: string): Promise<{ ok: boolean }> {
  return { ok: id.length > 0 };
}
