import { spawn } from "node:child_process";
import { locatePython, locateSidecar, type PythonLocation } from "./locate.js";

export { locatePython, locateSidecar, type PythonLocation } from "./locate.js";

/** Edge as the sidecar wants it — the schema's shape, minus everything it ignores. */
export interface DeepEdgeInput {
  from: string;
  to: string;
  kind: string;
}

export interface DeepRequest {
  nodes: string[];
  edges: DeepEdgeInput[];
  options?: {
    maxFeedbackEdges?: number;
    minClusterSize?: number;
    seed?: number;
  };
}

export interface DeepMetrics {
  pagerank: number;
  betweenness: number;
}

export interface DeepCluster {
  id: string;
  label: string;
  nodes: string[];
}

export interface DeepFeedbackEdge {
  from: string;
  to: string;
  /** How many cycles cutting this edge would break. */
  breaks: number;
}

export interface DeepResult {
  metrics: Record<string, DeepMetrics>;
  clusters: DeepCluster[];
  cycles: string[][];
  feedbackEdges: DeepFeedbackEdge[];
  notes: string[];
}

/**
 * Why the sidecar could not run.
 *
 * Kept as a discriminated kind rather than a message, because `doctor` and the
 * deep stage say different things about each: "python is not installed" is
 * advice to the user, "networkx is missing" is a one-line fix, and
 * "analysis-failed" is a bug worth reporting. Collapsing them into a string
 * would make the difference unrecoverable at the call site.
 */
export type DeepFailureKind =
  | "no-python"
  | "no-sidecar"
  | "missing-dependency"
  | "spawn-failed"
  | "bad-response"
  | "analysis-failed"
  | "timeout";

export interface DeepFailure {
  ok: false;
  kind: DeepFailureKind;
  message: string;
}

export type DeepOutcome = ({ ok: true } & DeepResult) | DeepFailure;

export interface ProbeSuccess {
  ok: true;
  /** Sidecar package version. */
  version: string;
  python: string;
  networkx: string;
  /** Interpreter that answered, and how it was found. */
  location: PythonLocation;
}

export type ProbeOutcome = ProbeSuccess | DeepFailure;

export interface BridgeOptions {
  /** Project root, so a `.venv` beside the code is preferred over the system python. */
  cwd: string;
  /** Wall-clock ceiling. The sidecar is optional; it never gets to hang a scan. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Asks whether deep analysis would work, without sending it a graph.
 *
 * `vibespector doctor` needs an answer to exactly this and nothing more, and
 * making it serialise a whole module graph to find out would be both slow and
 * a different code path from the one it is reporting on.
 */
export async function probeSidecar(options: BridgeOptions): Promise<ProbeOutcome> {
  const python = await locatePython(options.cwd);
  if (python === undefined) {
    return {
      ok: false,
      kind: "no-python",
      message: "No python3 found on PATH or in a project virtualenv.",
    };
  }

  const sidecar = await locateSidecar();
  if (sidecar === undefined) {
    return {
      ok: false,
      kind: "no-sidecar",
      message: "The vibespector_deep package could not be located.",
    };
  }

  const response = await run(python, sidecar, ["--probe"], "", options);
  if (!response.ok) return response;

  const parsed = response.value as Partial<ProbeSuccess> & { errorKind?: string };
  if (parsed.ok !== true) {
    return {
      ok: false,
      kind: toFailureKind(parsed.errorKind),
      message: String((response.value as { error?: unknown }).error ?? "unknown error"),
    };
  }

  return {
    ok: true,
    version: parsed.version ?? "unknown",
    python: parsed.python ?? "unknown",
    networkx: parsed.networkx ?? "unknown",
    location: python,
  };
}

/**
 * Runs the deep analysis.
 *
 * Never throws. Every failure — no interpreter, no networkx, a crash inside the
 * analysis, a timeout — comes back as a `DeepFailure` the caller can put in a
 * stage report. The sidecar is optional by design, and an optional component
 * that can abort the scan is not optional.
 */
export async function runDeepAnalysis(
  request: DeepRequest,
  options: BridgeOptions,
): Promise<DeepOutcome> {
  const python = await locatePython(options.cwd);
  if (python === undefined) {
    return {
      ok: false,
      kind: "no-python",
      message: "No python3 found on PATH or in a project virtualenv.",
    };
  }

  const sidecar = await locateSidecar();
  if (sidecar === undefined) {
    return {
      ok: false,
      kind: "no-sidecar",
      message: "The vibespector_deep package could not be located.",
    };
  }

  const response = await run(python, sidecar, [], JSON.stringify(request), options);
  if (!response.ok) return response;

  const payload = response.value as Partial<DeepResult> & {
    error?: string;
    errorKind?: string;
  };

  if (payload.error !== undefined) {
    return {
      ok: false,
      kind: toFailureKind(payload.errorKind),
      message: payload.error,
    };
  }

  return {
    ok: true,
    metrics: payload.metrics ?? {},
    clusters: payload.clusters ?? [],
    cycles: payload.cycles ?? [],
    feedbackEdges: payload.feedbackEdges ?? [],
    notes: payload.notes ?? [],
  };
}

type RunOutcome = { ok: true; value: unknown } | DeepFailure;

/**
 * One request, one process, no reuse.
 *
 * `PYTHONPATH` is prepended rather than replaced so a virtualenv's own paths
 * survive; `-B` keeps the sidecar from scattering `__pycache__` directories
 * through a source tree the user did not ask us to write to.
 */
async function run(
  python: PythonLocation,
  sidecar: string,
  args: readonly string[],
  input: string,
  options: BridgeOptions,
): Promise<RunOutcome> {
  const existing = process.env["PYTHONPATH"];
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise<RunOutcome>((resolveRun) => {
    let settled = false;
    const finish = (outcome: RunOutcome): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveRun(outcome);
    };

    const child = spawn(python.command, ["-B", "-m", "vibespector_deep", ...args], {
      cwd: options.cwd,
      env: {
        ...process.env,
        PYTHONPATH:
          existing === undefined || existing === ""
            ? sidecar
            : `${sidecar}${process.platform === "win32" ? ";" : ":"}${existing}`,
        // Line buffering would interleave a partial JSON document with our read.
        PYTHONUNBUFFERED: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({
        ok: false,
        kind: "timeout",
        message: `Deep analysis did not finish within ${timeoutMs}ms.`,
      });
    }, timeoutMs);
    timer.unref?.();

    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.on("error", (error) => {
      finish({ ok: false, kind: "spawn-failed", message: error.message });
    });

    child.on("close", (code) => {
      if (stdout.trim() === "") {
        finish({
          ok: false,
          kind: code === 0 ? "bad-response" : "spawn-failed",
          message:
            stderr.trim() === ""
              ? `The sidecar exited with code ${String(code)} and said nothing.`
              : stderr.trim().split("\n").slice(-3).join("\n"),
        });
        return;
      }

      try {
        finish({ ok: true, value: JSON.parse(stdout) });
      } catch {
        finish({
          ok: false,
          kind: "bad-response",
          message: `The sidecar wrote something that is not JSON: ${stdout.slice(0, 200)}`,
        });
      }
    });

    child.stdin.on("error", () => {
      // A sidecar that exited before reading stdin has already told us why on
      // stdout; EPIPE here is a symptom, not the diagnosis.
    });
    child.stdin.end(input);
  });
}

function toFailureKind(raw: string | undefined): DeepFailureKind {
  switch (raw) {
    case "missing-dependency":
      return "missing-dependency";
    case "analysis-failed":
      return "analysis-failed";
    default:
      return "bad-response";
  }
}
