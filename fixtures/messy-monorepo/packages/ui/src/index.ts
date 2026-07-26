// Barrel file.
//
// Re-exports make everything downstream look used from a file-reachability
// point of view: `Unused.ts` is imported *by the barrel*, so naive analysis
// keeps it forever. Seeing through this is the whole point of symbol-level
// dead-code detection.
export { renderButton } from "./Button.js";
export { renderBadge } from "./Unused.js";
