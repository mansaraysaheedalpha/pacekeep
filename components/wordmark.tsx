import { BRAND_GREEN, BRAND_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

export function Wordmark({ className }: { className?: string }) {
  return (
    <div
      className={cn("text-2xl font-semibold tracking-tight", className)}
      style={{ color: BRAND_GREEN }}
    >
      {BRAND_NAME}
    </div>
  );
}
