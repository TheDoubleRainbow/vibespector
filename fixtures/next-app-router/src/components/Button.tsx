"use client";

import { saveUser } from "@/app/actions";
import { useCounter } from "@/hooks/useCounter";

/** Props for {@link Button}. Fully resolvable from a local interface. */
export interface ButtonProps {
  /** Text rendered inside the button. */
  label: string;
  /** Visual weight. */
  variant?: "primary" | "ghost";
  /** Disables interaction. */
  disabled?: boolean;
  onPress?: () => void;
}

/**
 * A click target that also demonstrates a client -> server-action edge.
 */
export function Button({
  label,
  variant = "primary",
  disabled = false,
  onPress,
}: ButtonProps) {
  const { count, increment } = useCounter();

  return (
    <button
      data-variant={variant}
      disabled={disabled}
      onClick={async () => {
        increment();
        await saveUser({ id: String(count), name: label, email: "" });
        onPress?.();
      }}
    >
      {label} ({count})
    </button>
  );
}
