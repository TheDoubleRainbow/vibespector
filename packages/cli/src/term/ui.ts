import pc from "picocolors";

/**
 * Whether we are talking to a person or to a pipe.
 *
 * Everything decorative — spinners, carriage returns, colour — is gated on
 * this. `vibespector json > out.json` has to produce a file that parses, and a
 * progress frame written to stderr is fine while one written to stdout is not.
 */
export const isInteractive = process.stderr.isTTY === true;

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export interface Spinner {
  update(text: string): void;
  succeed(text: string): void;
  fail(text: string): void;
  stop(): void;
}

/**
 * Progress indicator on stderr, degrading to plain lines when not on a TTY.
 *
 * Never stdout: `vibespector json` writes a document there and a spinner frame
 * in the middle of it would be a very confusing bug to chase down.
 */
export function createSpinner(initial: string): Spinner {
  let text = initial;
  let frame = 0;
  let timer: NodeJS.Timeout | undefined;

  const render = (): void => {
    process.stderr.write(`\r${pc.cyan(FRAMES[frame] ?? "")} ${text}${" ".repeat(8)}`);
    frame = (frame + 1) % FRAMES.length;
  };

  const clear = (): void => {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
    if (isInteractive) process.stderr.write(`\r${" ".repeat(text.length + 16)}\r`);
  };

  if (isInteractive) {
    render();
    timer = setInterval(render, 80);
    timer.unref();
  } else {
    process.stderr.write(`${text}\n`);
  }

  return {
    update(next) {
      text = next;
      if (!isInteractive) process.stderr.write(`${next}\n`);
    },
    succeed(next) {
      clear();
      process.stderr.write(`${pc.green("✓")} ${next}\n`);
    },
    fail(next) {
      clear();
      process.stderr.write(`${pc.red("✗")} ${next}\n`);
    },
    stop: clear,
  };
}

export function info(message: string): void {
  process.stderr.write(`${message}\n`);
}

export function warn(message: string): void {
  process.stderr.write(`${pc.yellow("!")} ${message}\n`);
}

export function error(message: string): void {
  process.stderr.write(`${pc.red("✗")} ${message}\n`);
}

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export { pc };
