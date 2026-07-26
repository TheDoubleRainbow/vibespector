// Validates the hand-written fixture oracles against themselves and against the
// files on disk.
//
// These expectations are written before the analyzer that satisfies them, which
// makes them the only thing keeping milestone 1 honest — and also the thing most
// likely to drift the moment someone renames a fixture file. Catching that here
// costs nothing; discovering it as a mysterious core test failure costs an hour.
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = ["next-app-router", "react-vite-spa", "messy-monorepo"];

let failures = 0;

function fail(fixture, message) {
  console.error(`  ✗ ${fixture}: ${message}`);
  failures += 1;
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

for (const fixture of fixtures) {
  const dir = join(root, "fixtures", fixture);
  const oraclePath = join(dir, "expected.json");

  let oracle;
  try {
    oracle = JSON.parse(await readFile(oraclePath, "utf8"));
  } catch (error) {
    fail(fixture, `expected.json is not valid JSON — ${error.message}`);
    continue;
  }

  const nodes = Object.keys(oracle.nodes ?? {});
  const known = new Set(nodes);

  if (nodes.length !== oracle.fileCount) {
    fail(
      fixture,
      `fileCount is ${oracle.fileCount} but ${nodes.length} nodes are described`,
    );
  }

  // Every path the oracle names must exist. This is the check that catches a
  // renamed fixture file before it becomes a confusing analyzer bug.
  for (const path of nodes) {
    if (!(await exists(join(dir, path)))) {
      fail(fixture, `nodes["${path}"] does not exist on disk`);
    }
  }

  for (const edge of oracle.edges ?? []) {
    if (!known.has(edge.from)) {
      fail(fixture, `edge.from "${edge.from}" is not a declared node`);
    }
    if (!known.has(edge.to)) {
      fail(fixture, `edge.to "${edge.to}" is not a declared node`);
    }
  }

  for (const entry of oracle.entryPoints ?? []) {
    if (!known.has(entry.path)) {
      fail(fixture, `entryPoint "${entry.path}" is not a declared node`);
    }
  }

  const issues = oracle.issues ?? {};
  for (const cycle of issues.cycle ?? []) {
    for (const path of cycle) {
      if (!known.has(path)) {
        fail(fixture, `cycle member "${path}" is not a declared node`);
      }
    }
  }
  for (const path of issues.unusedFiles ?? []) {
    if (!known.has(path)) {
      fail(fixture, `unusedFile "${path}" is not a declared node`);
    }
  }
  for (const entry of issues.unusedExports ?? []) {
    if (!known.has(entry.path)) {
      fail(fixture, `unusedExport path "${entry.path}" is not a declared node`);
    }
  }
  for (const path of Object.keys(oracle.props ?? {})) {
    if (!known.has(path)) {
      fail(fixture, `props entry "${path}" is not a declared node`);
    }
  }

  if (failures === 0) {
    console.log(
      `  ✓ ${fixture.padEnd(18)} ${nodes.length} nodes, ${(oracle.edges ?? []).length} edges`,
    );
  }
}

if (failures > 0) {
  console.error(`\n${failures} fixture oracle problem(s).`);
  process.exit(1);
}

console.log("fixture oracles consistent");
