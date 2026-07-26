import { resolve } from "node:path";
import { simpleGit, type SimpleGit } from "simple-git";
import { toPosix, type ChangedFile, type CoChangePair, type GitContext } from "@vibespector/schema";
import type { AnalysisContext } from "../context.js";
import type { Stage, StageOutcome } from "../pipeline.js";
import { pathExists } from "../util/fs.js";

/**
 * How many commits are sampled for churn and co-change.
 *
 * Enough to see a pattern, few enough that the stage stays well under a second
 * on a large repository. Co-change is a signal about current habits — a pair of
 * files that moved together two years ago and never since is history, not
 * coupling.
 */
const SAMPLE_COMMITS = 200;

/**
 * Reads what has changed, and how the repository has been changing.
 *
 * Three separate things, and they answer different questions:
 *
 * - **The diff.** Which files this change touches. Projected onto the graph in
 *   diff mode, it is the one view no dependency-graph viewer offers.
 * - **Churn.** How often each file has been edited recently. High churn on a
 *   high-centrality module is the most reliable "here be dragons" signal a
 *   static analyzer can produce.
 * - **Co-change.** Pairs of files that keep getting committed together. This is
 *   the one signal static analysis genuinely cannot see: two files with no
 *   import edge between them that always move in lockstep almost always share
 *   an undocumented contract.
 *
 * Absent git degrades to a `none` context rather than failing the stage. Plenty
 * of people run a tool like this against a directory they just downloaded.
 */
export const gitStage: Stage = {
  id: "06-git",

  async run(ctx: AnalysisContext): Promise<StageOutcome> {
    if (!(await pathExists(resolve(ctx.root, ".git")))) {
      ctx.git = emptyContext();
      return { skipped: true, note: "Not a git repository — diff mode is unavailable." };
    }

    const git = simpleGit({ baseDir: ctx.root, maxConcurrentProcesses: 1 });

    if (!(await git.checkIsRepo())) {
      ctx.git = emptyContext();
      return { skipped: true, note: "Not a git repository — diff mode is unavailable." };
    }

    const since = ctx.options.since;
    const changed = since === undefined
      ? await workingTreeChanges(git)
      : await changesSince(git, since);

    if (changed === undefined) {
      ctx.git = emptyContext();
      return {
        skipped: true,
        note: `--since ${String(since)} could not be resolved to a commit.`,
      };
    }

    const history = await sampleHistory(git);

    ctx.git = {
      available: true,
      mode: since === undefined ? "working-tree" : "since",
      ...(since === undefined ? {} : { base: since }),
      ...(history.head === undefined ? {} : { head: history.head }),
      ...(history.branch === undefined ? {} : { branch: history.branch }),
      changed: changed.filter((file) => ctx.nodes.has(file.path)),
      coChange: history.coChange.filter(
        (pair) => ctx.nodes.has(pair.a) && ctx.nodes.has(pair.b),
      ),
      sampledCommits: history.sampled,
    };

    applyToNodes(ctx, history.churn, history.lastModified);
    ctx.engines["git"] = (await gitVersion(git)) ?? "unknown";

    const skipped = changed.length - ctx.git.changed.length;
    return {
      note:
        `${ctx.git.changed.length} changed files, ${history.sampled} commits sampled` +
        (skipped > 0 ? `, ${skipped} outside the module graph` : ""),
    };
  },
};

/**
 * The context for a project git cannot describe.
 *
 * `available: false` rather than an absent `git` field, because the two mean
 * different things to the UI: no context at all is "nobody looked", while this
 * is "we looked and there is no history here". Why not is carried by the stage
 * report — `GitContext` describes a diff, and a field explaining its own
 * absence would be read by nothing.
 */
function emptyContext(): GitContext {
  return {
    available: false,
    mode: "none",
    changed: [],
    coChange: [],
    sampledCommits: 0,
  };
}

/**
 * The uncommitted diff: staged, unstaged, and untracked.
 *
 * Untracked files are collected separately and kept as their own status.
 * `git diff` cannot see them at all, so a merged list would report a brand new
 * file as +0/−0 — which reads as "touched but unchanged", the opposite of true.
 */
async function workingTreeChanges(git: SimpleGit): Promise<ChangedFile[]> {
  const numstat = await git.raw(["diff", "HEAD", "--numstat", "--find-renames"]);
  const status = await git.raw(["diff", "HEAD", "--name-status", "--find-renames"]);

  const counts = parseNumstat(numstat);
  const files = parseNameStatus(status, counts);

  const untracked = await git.raw([
    "ls-files",
    "--others",
    "--exclude-standard",
  ]);
  for (const line of untracked.split("\n")) {
    const path = toPosix(line.trim());
    if (path === "") continue;
    files.push({ path, status: "untracked", added: 0, removed: 0 });
  }

  return files.sort((a, b) => a.path.localeCompare(b.path));
}

/** `--since <ref>`: everything between that ref and HEAD. */
async function changesSince(
  git: SimpleGit,
  ref: string,
): Promise<ChangedFile[] | undefined> {
  let base: string;
  try {
    // The merge base rather than the ref itself, so `--since main` on a branch
    // shows what the branch did rather than also everything main did after it
    // diverged.
    base = (await git.raw(["merge-base", ref, "HEAD"])).trim();
  } catch {
    return undefined;
  }
  if (base === "") return undefined;

  const numstat = await git.raw([
    "diff",
    `${base}..HEAD`,
    "--numstat",
    "--find-renames",
  ]);
  const status = await git.raw([
    "diff",
    `${base}..HEAD`,
    "--name-status",
    "--find-renames",
  ]);

  return parseNameStatus(status, parseNumstat(numstat)).sort((a, b) =>
    a.path.localeCompare(b.path),
  );
}

interface LineCount {
  added: number;
  removed: number;
}

function parseNumstat(raw: string): Map<string, LineCount> {
  const counts = new Map<string, LineCount>();

  for (const line of raw.split("\n")) {
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const [added, removed, ...rest] = parts;

    // A binary file's counts are `-`, which is not zero — it is "not countable".
    const path = toPosix(renamedTarget(rest.join("\t")));
    counts.set(path, {
      added: Number.parseInt(added ?? "0", 10) || 0,
      removed: Number.parseInt(removed ?? "0", 10) || 0,
    });
  }

  return counts;
}

const STATUS_LETTERS: Record<string, ChangedFile["status"]> = {
  A: "added",
  M: "modified",
  D: "deleted",
  R: "renamed",
  C: "added",
  T: "modified",
};

function parseNameStatus(raw: string, counts: Map<string, LineCount>): ChangedFile[] {
  const files: ChangedFile[] = [];

  for (const line of raw.split("\n")) {
    const parts = line.split("\t");
    const code = parts[0]?.trim();
    if (code === undefined || code === "") continue;

    const letter = code[0] ?? "";
    const status = STATUS_LETTERS[letter];
    if (status === undefined) continue;

    // A rename is `R100\told\tnew`; everything else is `M\tpath`.
    const isRename = letter === "R" || letter === "C";
    const path = toPosix((isRename ? parts[2] : parts[1]) ?? "");
    if (path === "") continue;

    const count = counts.get(path) ?? { added: 0, removed: 0 };
    files.push({
      path,
      status,
      added: count.added,
      removed: count.removed,
      ...(isRename && parts[1] !== undefined
        ? { previousPath: toPosix(parts[1]) }
        : {}),
    });
  }

  return files;
}

/** `old => new` inside a numstat path, which git writes for some renames. */
function renamedTarget(path: string): string {
  const arrow = path.indexOf(" => ");
  if (arrow === -1) return path.trim();
  return path.slice(arrow + 4).replace(/[{}]/g, "").trim();
}

interface History {
  churn: Map<string, number>;
  lastModified: Map<string, string>;
  coChange: CoChangePair[];
  sampled: number;
  head: string | undefined;
  branch: string | undefined;
}

/**
 * Walks recent commits once, deriving churn, recency and co-change together.
 *
 * One `git log` rather than three, because the expensive part is git writing
 * the history out, not us reading it.
 */
async function sampleHistory(git: SimpleGit): Promise<History> {
  const churn = new Map<string, number>();
  const lastModified = new Map<string, string>();
  const together = new Map<string, number>();
  let sampled = 0;

  let raw = "";
  try {
    raw = await git.raw([
      "log",
      `-n${SAMPLE_COMMITS}`,
      "--name-only",
      "--no-merges",
      "--pretty=format:%x00%H%x00%cI",
    ]);
  } catch {
    // A repository with no commits at all. Everything below copes with zero.
  }

  for (const commit of splitCommits(raw)) {
    sampled += 1;
    for (const path of commit.files) {
      churn.set(path, (churn.get(path) ?? 0) + 1);
      // The log is newest-first, so the first timestamp seen is the latest one.
      if (!lastModified.has(path)) lastModified.set(path, commit.date);
    }

    // Huge commits — a formatting sweep, a dependency bump — pair every file
    // with every other and would drown the real signal in O(n²) noise. A commit
    // touching forty files says nothing about which two belong together.
    if (commit.files.length < 2 || commit.files.length > 12) continue;

    const sorted = [...commit.files].sort();
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        // NUL separator, for the same reason the log format uses one: it is
        // the only byte that cannot appear inside either path.
        const key = `${sorted[i]}\0${sorted[j]}`;
        together.set(key, (together.get(key) ?? 0) + 1);
      }
    }
  }

  const coChange: CoChangePair[] = [...together.entries()]
    // A single shared commit is a coincidence. Two is a habit.
    .filter(([, count]) => count >= 2)
    .map(([key, count]) => {
      const [a = "", b = ""] = key.split("\0");
      return { a, b, count };
    })
    .sort((x, y) => y.count - x.count || x.a.localeCompare(y.a))
    .slice(0, 200);

  const head = await safeRaw(git, ["rev-parse", "HEAD"]);
  const branch = await safeRaw(git, ["rev-parse", "--abbrev-ref", "HEAD"]);

  return { churn, lastModified, coChange, sampled, head, branch };
}

interface CommitBlock {
  date: string;
  files: string[];
}

/**
 * Splits `git log --pretty=format:%x00%H%x00%cI --name-only` into commits.
 *
 * The NUL delimiters are why the format string asks for them. A filename may
 * contain spaces, newlines and very nearly any other byte, so splitting the log
 * on whitespace — or trusting a blank line to separate commits — misreads any
 * repository unlucky enough to contain one. NUL is the single byte a path
 * cannot hold.
 *
 * Each record arrives as `\0<hash>\0<date>\n<file>\n<file>`, so splitting on
 * NUL yields an empty leading chunk and then alternating hash and body.
 */
function splitCommits(raw: string): CommitBlock[] {
  const commits: CommitBlock[] = [];

  const chunks = raw.split("\0");
  for (let index = 1; index + 1 < chunks.length; index += 2) {
    const lines = (chunks[index + 1] ?? "").split("\n");
    const date = (lines.shift() ?? "").trim();

    const files = lines
      .map((line) => toPosix(line.trim()))
      .filter((line) => line !== "");

    commits.push({ date, files });
  }

  return commits;
}

/**
 * Copies per-file history onto the nodes.
 *
 * On the node rather than only in `git.changed`, because the tree and the
 * detail drawer both want to answer "is this file hot?" without cross-
 * referencing a second list on every render.
 */
function applyToNodes(
  ctx: AnalysisContext,
  churn: ReadonlyMap<string, number>,
  lastModified: ReadonlyMap<string, string>,
): void {
  const changed = new Map(ctx.git?.changed.map((file) => [file.path, file]) ?? []);

  for (const [id, node] of ctx.nodes) {
    const file = changed.get(id);
    const count = churn.get(id);
    const modified = lastModified.get(id);
    if (file === undefined && count === undefined && modified === undefined) continue;

    node.git = {
      ...(file === undefined
        ? {}
        : { status: file.status, added: file.added, removed: file.removed }),
      ...(count === undefined ? {} : { churn: count }),
      ...(modified === undefined ? {} : { lastModified: modified }),
    };
  }
}

async function safeRaw(git: SimpleGit, args: string[]): Promise<string | undefined> {
  try {
    const value = (await git.raw(args)).trim();
    return value === "" ? undefined : value;
  } catch {
    return undefined;
  }
}

async function gitVersion(git: SimpleGit): Promise<string | undefined> {
  try {
    const version = await git.version();
    return `${version.major}.${version.minor}.${version.patch}`;
  } catch {
    return undefined;
  }
}
