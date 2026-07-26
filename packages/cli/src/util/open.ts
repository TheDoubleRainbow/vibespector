import { spawn } from "node:child_process";

/**
 * Opens a URL in the default browser.
 *
 * Hand-rolled rather than pulled from npm because it is one `spawn` per
 * platform, and the published packages that do this carry a dependency tree
 * that would be a visible fraction of the CLI's whole install size.
 *
 * Failure is deliberately silent: the caller has already printed the URL, so a
 * headless machine or an unusual desktop should not turn into an error the user
 * has to read past.
 */
export function openInBrowser(url: string): void {
  const [command, args] =
    process.platform === "win32"
      ? // `start` is a cmd builtin, and the empty string is the window title —
        // without it, cmd treats a quoted URL as the title and opens nothing.
        ["cmd", ["/c", "start", "", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];

  try {
    const child = spawn(command, args, { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
  } catch {
    // Nothing to do — the URL is already on screen.
  }
}
