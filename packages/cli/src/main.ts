#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { DEFAULT_MAX_NODES, findProjectRoot } from "@vibespector/core";
import { runDoctor } from "./commands/doctor.js";
import { DEFAULT_SNAPSHOT_PATH, runScan } from "./commands/scan.js";
import { DEFAULT_PORT, readSnapshotFile, runServe } from "./commands/serve.js";
import { error, info, pc } from "./term/ui.js";

const COMMANDS = ["scan", "serve", "json", "doctor"] as const;
type Command = (typeof COMMANDS)[number];

/**
 * Flags the documented CLI surface promises but no milestone has built yet.
 *
 * Listed rather than dropped so that passing one produces "arrives in milestone
 * 7" instead of "unknown option". Silently accepting a flag that does nothing
 * is the worst of the three outcomes: the user believes they filtered the
 * output and they did not.
 */
const PLANNED: Record<string, string> = {
  watch: "milestone 8 (watch mode)",
  "no-cache": "milestone 8 (caching)",
};

/** Modes the UI can open in. Mirrors `MODES` in `apps/ui/src/lib/state/url.ts`. */
const MODES = ["overview", "dead", "diff"] as const;
type UiMode = (typeof MODES)[number];

const HELP = `
  ${pc.bold("vibespector")} — understand a React/Next codebase without reading all of it

  ${pc.dim("usage")}
    vibespector [dir]              scan, serve and open the browser
    vibespector scan [dir]         analyze only, write ${DEFAULT_SNAPSHOT_PATH}
    vibespector serve [snapshot]   serve the UI against an existing snapshot
    vibespector json [dir]         write a snapshot to stdout, for CI
    vibespector doctor [dir]       report what this environment supports

  ${pc.dim("options")}
    --port <n>       port to serve on (default ${DEFAULT_PORT}, steps up if busy)
    --host <host>    interface to bind (default 127.0.0.1)
    --out <path>     where scan writes its snapshot
    --max-nodes <n>  how many modules the graph draws (default ${DEFAULT_MAX_NODES})
    --deep           run the Python sidecar: clusters, betweenness, cycle cuts
    --mode <mode>    open the UI in overview, dead or diff
    --since <ref>    diff against a ref instead of the working tree
    --ignore <glob>  exclude paths from analysis (repeatable)
    --no-open        do not open a browser
    --quiet          suppress the terminal report
    --version        print the version
    --help           print this
`;

export async function main(argv: string[]): Promise<number> {
  let parsed: ReturnType<typeof parseArgs<typeof CONFIG>>;
  try {
    parsed = parseArgs({ ...CONFIG, args: argv });
  } catch (cause) {
    error(cause instanceof Error ? cause.message : String(cause));
    info(pc.dim("  run `vibespector --help` for the full list"));
    return 1;
  }

  const flags = parsed.values;

  if (flags.help === true) {
    info(HELP);
    return 0;
  }
  if (flags.version === true) {
    info(await readVersion());
    return 0;
  }

  for (const [flag, milestone] of Object.entries(PLANNED)) {
    if (flags[flag as keyof typeof flags] !== undefined) {
      error(`--${flag} is not implemented yet — it arrives in ${milestone}.`);
      return 1;
    }
  }

  const [maybeCommand, ...rest] = parsed.positionals;
  const command: Command | undefined = COMMANDS.includes(maybeCommand as Command)
    ? (maybeCommand as Command)
    : undefined;
  const target = command === undefined ? maybeCommand : rest[0];

  const port = flags.port === undefined ? DEFAULT_PORT : Number(flags.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    error(`--port must be a number between 1 and 65535, got \`${String(flags.port)}\`.`);
    return 1;
  }

  const host = flags.host ?? "127.0.0.1";
  const quiet = flags.quiet === true;

  const deep = flags.deep === true;

  const since = flags.since;
  const ignore = flags.ignore;

  if (flags.mode !== undefined && !(MODES as readonly string[]).includes(flags.mode)) {
    error(`--mode must be one of ${MODES.join(", ")}, got \`${flags.mode}\`.`);
    return 1;
  }

  // Asking for a diff and then landing on the overview would be answering a
  // different question from the one that was asked. An explicit `--mode` still
  // wins, because someone who names both means it.
  const mode = flags.mode ?? (since === undefined ? undefined : "diff");

  const maxNodes =
    flags["max-nodes"] === undefined ? undefined : Number(flags["max-nodes"]);
  if (maxNodes !== undefined && (!Number.isInteger(maxNodes) || maxNodes < 1)) {
    error(
      `--max-nodes must be a positive integer, got \`${String(flags["max-nodes"])}\`.`,
    );
    return 1;
  }

  switch (command) {
    case "doctor":
      return runDoctor(resolve(target ?? process.cwd()));

    case "json": {
      // stdout carries the document, so every human-facing byte goes to stderr.
      const snapshot = await runScan({
        dir: resolve(target ?? process.cwd()),
        maxNodes,
        deep,
        since,
        ignore,
        quiet: true,
      });
      process.stdout.write(`${JSON.stringify(snapshot)}\n`);
      return 0;
    }

    case "scan": {
      const dir = resolve(target ?? process.cwd());
      await runScan({
        dir,
        out: flags.out ?? (await defaultOut(dir)),
        maxNodes,
        deep,
        since,
        ignore,
        quiet,
      });
      return 0;
    }

    case "serve": {
      const snapshot = await readSnapshotFile(
        target ?? (await defaultOut(resolve(process.cwd()))),
      );
      await runServe({
        snapshot,
        port,
        host,
        open: flags["no-open"] !== true,
        ...(mode === undefined ? {} : { mode: mode as UiMode }),
      });
      return 0;
    }

    default: {
      const dir = resolve(target ?? process.cwd());
      const snapshot = await runScan({
        dir,
        out: flags.out ?? (await defaultOut(dir)),
        maxNodes,
        deep,
        since,
        ignore,
        quiet,
      });
      await runServe({
        snapshot,
        port,
        host,
        open: flags["no-open"] !== true,
        ...(mode === undefined ? {} : { mode: mode as UiMode }),
      });
      return 0;
    }
  }
}

const CONFIG = {
  allowPositionals: true,
  options: {
    help: { type: "boolean" },
    version: { type: "boolean" },
    port: { type: "string" },
    host: { type: "string" },
    out: { type: "string" },
    quiet: { type: "boolean" },
    "no-open": { type: "boolean" },
    "max-nodes": { type: "string" },
    ignore: { type: "string", multiple: true },
    // Declared so they fail with an explanation rather than "unknown option".
    mode: { type: "string" },
    since: { type: "string" },
    deep: { type: "boolean" },
    watch: { type: "boolean" },
    "no-cache": { type: "boolean" },
  },
} as const;

/** Snapshots live under the analyzed project, not under whatever cwd you ran from. */
async function defaultOut(dir: string): Promise<string> {
  return resolve(await findProjectRoot(dir), DEFAULT_SNAPSHOT_PATH);
}

async function readVersion(): Promise<string> {
  const manifest = fileURLToPath(new URL("../package.json", import.meta.url));
  try {
    const parsed = JSON.parse(await readFile(manifest, "utf8")) as { version?: string };
    return parsed.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (cause: unknown) => {
      error(cause instanceof Error ? cause.message : String(cause));
      process.exitCode = 1;
    },
  );
}
