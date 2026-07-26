import { format } from "date-fns";

/** Used by the dashboard page. */
export function formatCurrency(amount: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
    amount,
  );
}

/**
 * Exported, imported by nobody.
 *
 * The file itself is very much alive, which is what makes this the interesting
 * case: file-level reachability says "keep", symbol-level analysis says "this
 * particular export is dead".
 */
export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

/** Also unused, and pulls in the only third-party runtime import in the fixture. */
export function formatDate(date: Date): string {
  return format(date, "yyyy-MM-dd");
}
