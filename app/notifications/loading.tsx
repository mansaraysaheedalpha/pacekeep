import { HeaderSkeleton, SkeletonBar } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main className="flex min-h-screen flex-col bg-gray-50 pb-12" aria-busy="true">
      <HeaderSkeleton />
      <ul className="divide-y divide-gray-100">
        {[0, 1, 2, 3, 4].map((i) => (
          <li key={i} className="flex items-start gap-3 bg-white px-5 py-4">
            <SkeletonBar className="mt-1.5 h-2.5 w-2.5 rounded-full" />
            <div className="flex-1 space-y-2">
              <SkeletonBar className="h-4 w-4/5" />
              <SkeletonBar className="h-3 w-20" />
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
