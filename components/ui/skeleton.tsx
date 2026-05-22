import { cn } from "@/lib/utils";

// Pulsing placeholder bar. Compose to build per-route skeletons.
export function SkeletonBar({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "animate-pulse rounded-md bg-gray-200/80",
        className,
      )}
    />
  );
}

// Standard top-of-screen header skeleton (back arrow + title + right action).
export function HeaderSkeleton() {
  return (
    <header className="flex items-center justify-between gap-2 border-b border-gray-100 bg-gray-50/95 px-3 py-3">
      <SkeletonBar className="h-10 w-10 rounded-full" />
      <SkeletonBar className="h-4 w-32" />
      <SkeletonBar className="h-10 w-10 rounded-full" />
    </header>
  );
}

// A "card-shaped" placeholder used by plan / target / notification lists.
export function CardSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-gray-200 bg-white p-4",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <SkeletonBar className="h-5 w-3/4" />
        <SkeletonBar className="h-5 w-16 rounded-full" />
      </div>
      <div className="mt-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <SkeletonBar className="h-7 w-7 rounded-full" />
          <SkeletonBar className="h-4 w-20" />
        </div>
        <SkeletonBar className="h-4 w-16" />
      </div>
    </div>
  );
}
