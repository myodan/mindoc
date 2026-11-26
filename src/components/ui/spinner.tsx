import { cn } from "cn";
import { LoaderCircle as SpinnerIcon } from "lucide-react";

import * as m from "~/paraglide/messages.js";

function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <SpinnerIcon
      data-slot="spinner"
      role="status"
      aria-label={m.bronze_lunar_fern()}
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  );
}

export { Spinner };
