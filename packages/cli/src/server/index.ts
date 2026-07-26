import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import type { Snapshot } from "@vibespector/schema";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".map": "application/json; charset=utf-8",
};

export interface ServeOptions {
  /** Directory holding the built UI. */
  uiDir: string;
  /** Snapshot served at `/api/snapshot`. */
  snapshot: Snapshot;
  port: number;
  /**
   * Loopback by default, and that is a deliberate default rather than an
   * oversight: this server hands out a complete map of the source tree, which
   * is not something to put on a shared network without being asked to.
   */
  host: string;
}

export interface RunningServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

export async function startServer(options: ServeOptions): Promise<RunningServer> {
  const body = JSON.stringify(options.snapshot);

  const server = createServer((request, response) => {
    handle(request, response, options, body).catch(() => {
      send(response, 500, { "content-type": "text/plain" }, "Internal error");
    });
  });

  const port = await listen(server, options.port, options.host);
  const displayHost = options.host === "0.0.0.0" ? "localhost" : options.host;

  return {
    port,
    url: `http://${displayHost}:${port}`,
    close: () =>
      new Promise<void>((resolveClose, rejectClose) => {
        server.close((error) => (error ? rejectClose(error) : resolveClose()));
      }),
  };
}

/**
 * Binds, stepping to the next port if one is taken.
 *
 * A tool you run casually should not fail because a previous run is still open
 * in a tab. Ten attempts is enough to get past a handful of stale servers and
 * few enough that a genuinely broken bind still reports itself.
 */
async function listen(
  server: ReturnType<typeof createServer>,
  preferred: number,
  host: string,
): Promise<number> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const port = preferred + attempt;
    try {
      await new Promise<void>((resolveBind, rejectBind) => {
        const onError = (error: NodeJS.ErrnoException): void => {
          server.removeListener("listening", onListening);
          rejectBind(error);
        };
        const onListening = (): void => {
          server.removeListener("error", onError);
          resolveBind();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, host);
      });
      return port;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error(
    `Could not bind a port in the range ${preferred}–${preferred + 9}. Pass --port to choose another.`,
  );
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  options: ServeOptions,
  snapshotBody: string,
): Promise<void> {
  const url = new URL(request.url ?? "/", "http://localhost");
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === "/api/snapshot") {
    send(response, 200, { "content-type": MIME[".json"]! }, snapshotBody);
    return;
  }

  if (pathname === "/api/health") {
    send(
      response,
      200,
      { "content-type": MIME[".json"]! },
      JSON.stringify({ ok: true, version: options.snapshot.version }),
    );
    return;
  }

  if (pathname.startsWith("/api/")) {
    send(response, 404, { "content-type": MIME[".json"]! }, `{"error":"not found"}`);
    return;
  }

  const file = await resolveStaticFile(options.uiDir, pathname);
  if (file === undefined) {
    send(response, 404, { "content-type": "text/plain; charset=utf-8" }, "Not found");
    return;
  }

  response.writeHead(200, {
    "content-type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
    // The snapshot is baked into this process, so a cached asset from a
    // previous run would show yesterday's codebase without saying so.
    "cache-control": "no-cache",
  });
  createReadStream(file).pipe(response);
}

/**
 * Maps a request path to a file inside the UI directory, or to `index.html`.
 *
 * The containment check is not ceremonial. `GET /../../etc/passwd` is a request
 * anyone can make, and this server runs against a developer's own machine.
 */
async function resolveStaticFile(
  uiDir: string,
  pathname: string,
): Promise<string | undefined> {
  const root = resolve(uiDir);
  const requested = resolve(join(root, normalize(pathname)));

  if (requested !== root && !requested.startsWith(root + sep)) return undefined;

  if (await isFile(requested)) return requested;

  // Unknown paths are client-side routes, so the SPA shell answers them. Asset
  // paths are excluded: a missing bundle should 404 loudly, not silently serve
  // HTML that the browser then fails to parse as JavaScript.
  if (extname(pathname) !== "") return undefined;

  const index = join(root, "index.html");
  return (await isFile(index)) ? index : undefined;
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

function send(
  response: ServerResponse,
  status: number,
  headers: Record<string, string>,
  body: string,
): void {
  response.writeHead(status, { ...headers, "cache-control": "no-cache" });
  response.end(body);
}
