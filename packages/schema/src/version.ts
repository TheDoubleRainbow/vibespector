/**
 * Version of the snapshot document format.
 *
 * Bump this on any change an older reader cannot survive: a removed field, a
 * renamed field, or a field whose meaning changed. Purely additive *optional*
 * fields do not require a bump — old readers ignore them and new readers must
 * already tolerate their absence.
 *
 * The UI refuses to render a snapshot whose version it does not recognise.
 * Rendering a mismatched snapshot half-correctly is worse than refusing: the
 * whole point of this tool is that you can trust what it draws.
 */
export const SNAPSHOT_VERSION = 1;

export type SnapshotVersion = typeof SNAPSHOT_VERSION;
