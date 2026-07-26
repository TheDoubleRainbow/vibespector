// Removes build output across the workspace without pulling in a dependency for it.
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { readdir } from "node:fs/promises";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspaceDirs = ["packages", "apps"];
const targets = ["dist", "coverage", "tsconfig.tsbuildinfo"];

for (const group of workspaceDirs) {
  let entries;
  try {
    entries = await readdir(join(root, group), { withFileTypes: true });
  } catch {
    continue; // group does not exist yet
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    for (const target of targets) {
      const path = join(root, group, entry.name, target);
      await rm(path, { recursive: true, force: true });
    }
  }
}

console.log("cleaned");
