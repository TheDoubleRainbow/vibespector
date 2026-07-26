import { fileURLToPath } from "node:url";

/**
 * Absolute path of the built UI.
 *
 * Hand-written rather than emitted by the Vite build, because the CLI has to be
 * able to `import` it before — and regardless of whether — that build has run.
 * Resolving through the package's own module URL means it keeps working from a
 * pnpm symlink in the workspace and from an unpacked tarball in node_modules,
 * which a path computed from the CLI's own location would not.
 */
export const uiDistDir = fileURLToPath(new URL("./dist/", import.meta.url));
