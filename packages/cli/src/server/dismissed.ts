import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

/** Where dismissals live, relative to the analyzed project root. */
export const DISMISSED_PATH = ".vibespector/dismissed.json";

export interface DismissedEntry {
  /** `Issue.id`. */
  id: string;
  /** ISO timestamp of the dismissal. */
  at: string;
  /** Optional free text — why this one is fine. */
  note?: string;
}

export interface DismissedFile {
  version: 1;
  dismissed: DismissedEntry[];
}

const EMPTY: DismissedFile = { version: 1, dismissed: [] };

/**
 * Dismissals, stored beside the snapshot in the project being analyzed.
 *
 * In the project rather than in a home directory, because "we have looked at
 * this one and it is fine" is a fact about the codebase, not about the machine
 * — it belongs in version control next to the code it describes, so the second
 * person to run the tool does not re-triage the same twenty findings.
 *
 * Keyed on `Issue.id`, which is why cycle members are sorted into a canonical
 * order before the id is built: an id that reshuffles between scans is a
 * dismissal that silently stops working.
 */
export class DismissedStore {
  readonly #path: string;

  constructor(projectRoot: string) {
    this.#path = resolve(projectRoot, DISMISSED_PATH);
  }

  get path(): string {
    return this.#path;
  }

  /**
   * Reads the file, treating anything unreadable as empty.
   *
   * A corrupt dismissals file must not stop the UI rendering. The worst case of
   * ignoring it is that some findings the user had hidden come back, which is
   * visible and recoverable; refusing to load is neither.
   */
  async read(): Promise<DismissedFile> {
    let text: string;
    try {
      text = await readFile(this.#path, "utf8");
    } catch {
      return { ...EMPTY, dismissed: [] };
    }

    try {
      const parsed = JSON.parse(text) as Partial<DismissedFile>;
      const dismissed = Array.isArray(parsed.dismissed) ? parsed.dismissed : [];
      return {
        version: 1,
        dismissed: dismissed
          .filter((entry): entry is DismissedEntry => typeof entry?.id === "string")
          .map((entry) => ({
            id: entry.id,
            at: typeof entry.at === "string" ? entry.at : new Date().toISOString(),
            ...(typeof entry.note === "string" ? { note: entry.note } : {}),
          })),
      };
    } catch {
      return { ...EMPTY, dismissed: [] };
    }
  }

  /** Adds or removes one dismissal and returns the new state. */
  async toggle(id: string, dismissed: boolean, note?: string): Promise<DismissedFile> {
    const current = await this.read();
    const without = current.dismissed.filter((entry) => entry.id !== id);

    const next: DismissedFile = {
      version: 1,
      dismissed: dismissed
        ? [
            ...without,
            {
              id,
              at: new Date().toISOString(),
              ...(note === undefined || note === "" ? {} : { note }),
            },
          ].sort((a, b) => a.id.localeCompare(b.id))
        : without,
    };

    await this.#write(next);
    return next;
  }

  /**
   * Writes through a temporary file and renames.
   *
   * `rename` is atomic on every platform this runs on, so a process killed
   * mid-write leaves the previous file intact rather than a truncated one the
   * next read has to throw away.
   */
  async #write(file: DismissedFile): Promise<void> {
    await mkdir(dirname(this.#path), { recursive: true });
    const temporary = `${this.#path}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(file, null, 2)}\n`, "utf8");
    await rename(temporary, this.#path);
  }
}
