import { shout } from "./cycle-a";

export function punctuate(text: string): string {
  return text.endsWith("!") ? text : `${shout(text)}!`;
}
