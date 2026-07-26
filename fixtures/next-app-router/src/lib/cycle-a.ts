// Half of a two-module cycle: a -> b -> a.
// Reachable from the home page, so it is alive *and* cyclic — a cycle detector
// that only looks at unreachable code would miss it entirely.
import { punctuate } from "./cycle-b";

export function greet(name: string): string {
  return punctuate(`Hello, ${name}`);
}

export function shout(text: string): string {
  return text.toUpperCase();
}
