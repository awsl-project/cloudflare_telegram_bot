import type { ComponentProps } from "react";
import { ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <span className={cn("relative block min-w-0", className)}>
      <select
        className="control block cursor-pointer appearance-none truncate pr-10 disabled:opacity-45 forced-colors:appearance-auto"
        {...props}
      />
      <ChevronsUpDown
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-3 my-auto size-4 text-muted-foreground forced-colors:hidden"
      />
    </span>
  );
}
