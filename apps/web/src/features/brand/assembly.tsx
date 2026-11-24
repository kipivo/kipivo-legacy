import { cn } from "@kipivo/ui/lib/utils";
import type { ComponentProps } from "react";

import assembly from "./motion/src/assembly.svg?no-inline";

export function Assembly({
  className,
  fetchPriority,
  sequence = "intro",
}: Pick<ComponentProps<"img">, "className" | "fetchPriority"> & {
  sequence?: "intro" | "hero";
}) {
  // Browsers can reuse an SVG image when only its fragment changes.
  const animated = `${assembly}${assembly.includes("?") ? "&" : "?"}motion=${sequence}#${sequence}`;

  return (
    <figure className={cn("overflow-hidden rounded-xl border border-border bg-card", className)}>
      <picture>
        <source media="(prefers-reduced-motion: no-preference)" srcSet={animated} />
        <img
          src={assembly}
          fetchPriority={fetchPriority}
          width={560}
          height={388}
          alt=""
          className="block h-auto w-full"
        />
      </picture>
    </figure>
  );
}
