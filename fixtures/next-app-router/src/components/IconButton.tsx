"use client";

import type { ComponentProps } from "react";
import { Button } from "./Button";

/**
 * Props are derived from another component's, so v1 cannot enumerate them.
 *
 * The correct output here is `propsResolution: "unresolved"` with an empty prop
 * list — showing `icon` alone, as though that were the whole surface, would be
 * worse than admitting the extractor could not work it out.
 */
export type IconButtonProps = ComponentProps<typeof Button> & {
  icon: string;
};

export function IconButton({ icon, ...rest }: IconButtonProps) {
  return (
    <span data-icon={icon}>
      <Button {...rest} />
    </span>
  );
}
