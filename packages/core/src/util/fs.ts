import { readFile, stat } from "node:fs/promises";

/** Reads and parses JSON, returning `undefined` for missing or malformed files. */
export async function readJsonFile<T>(path: string): Promise<T | undefined> {
  const text = await readTextFile(path);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(stripBom(text)) as T;
  } catch {
    return undefined;
  }
}

/** Reads a file as UTF-8, returning `undefined` rather than throwing on ENOENT. */
export async function readTextFile(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return undefined;
  }
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Physical line count.
 *
 * Deliberately not "lines of code" in the blank-and-comment-stripped sense.
 * That number needs a per-language parser to be defensible, and every consumer
 * here — node sizing, a total in the header — only needs a proportional measure
 * of bulk. A precise-looking figure derived from a guess would be worse.
 */
export function countLines(source: string): number {
  if (source.length === 0) return 0;
  let lines = 1;
  for (let index = 0; index < source.length; index += 1) {
    if (source.charCodeAt(index) === 10) lines += 1;
  }
  // A trailing newline terminates the last line rather than starting a new one.
  return source.endsWith("\n") ? lines - 1 : lines;
}
