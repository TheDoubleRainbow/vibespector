import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { uiDistDir } from "@vibespector/ui";
import { parseSnapshot, type Snapshot } from "@vibespector/schema";
import { startServer } from "../server/index.js";
import { info, pc } from "../term/ui.js";
import { openInBrowser } from "../util/open.js";

export const DEFAULT_PORT = 7717;

export interface ServeCommandOptions {
  snapshot: Snapshot;
  port: number;
  host: string;
  open: boolean;
  /** Mode the browser opens in. The UI reads its whole view state from the URL. */
  mode?: "overview" | "dead" | "diff";
}

/**
 * Serves the UI and blocks until interrupted.
 *
 * Resolves only on shutdown so `main` can `await` it — otherwise the process
 * would fall off the end of the command and exit while the server is listening.
 */
export async function runServe(options: ServeCommandOptions): Promise<void> {
  const server = await startServer({
    uiDir: uiDistDir,
    snapshot: options.snapshot,
    port: options.port,
    host: options.host,
  });

  // `--mode` is expressed as a URL rather than as server state, because the UI
  // already treats the query string as the single source of truth for what you
  // are looking at. A second channel for the same fact would be one that could
  // disagree with the address bar.
  const url =
    options.mode === undefined || options.mode === "overview"
      ? server.url
      : `${server.url}/?mode=${options.mode}`;

  info(`  ${pc.green("➜")} ${pc.bold(url)}`);
  info(pc.dim("  ctrl-c to stop"));
  info("");

  if (options.open) openInBrowser(url);

  await new Promise<void>((resolveClosed) => {
    const shutdown = (): void => {
      info("");
      void server.close().then(resolveClosed, resolveClosed);
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  });
}

/**
 * Reads a snapshot written by an earlier `scan`.
 *
 * Validation is not optional here: the file is the entire contract between the
 * two halves of the tool, and a stale one from a previous format is exactly the
 * case `parseSnapshot` exists to turn into one clear sentence.
 */
export async function readSnapshotFile(path: string): Promise<Snapshot> {
  const absolute = resolve(path);
  let text: string;
  try {
    text = await readFile(absolute, "utf8");
  } catch {
    throw new Error(`No snapshot at ${absolute}. Run \`vibespector scan\` first.`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${absolute} is not valid JSON.`);
  }

  return parseSnapshot(parsed);
}
