import type { FC } from "react";

/** Props declared separately and applied via `FC<Props>` rather than a parameter annotation. */
interface WidgetProps {
  /** Numeric value to display. */
  value: number;
  /** Caption shown above the value. */
  label: string;
  /** Rendered smaller when true. */
  compact?: boolean;
}

/**
 * Reads its props off the `FC` type argument, not the destructured parameter.
 * Extraction has to follow the generic, not just the parameter annotation.
 */
export const Widget: FC<WidgetProps> = ({ value, label, compact = false }) => (
  <div data-compact={compact}>
    <span>{label}</span>
    <strong>{value}</strong>
  </div>
);
