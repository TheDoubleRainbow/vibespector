// Reachable only through the barrel. Nothing outside the package ever imports
// `renderBadge`, so this file is dead in practice while looking alive on paper.
export function renderBadge(text: string): string {
  return `<span class="badge">${text}</span>`;
}
