import { HeaderSkeleton, SkeletonBar } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main className="flex min-h-screen flex-col bg-gray-50 pb-20" aria-busy="true">
      <HeaderSkeleton />
      <div className="space-y-6 px-5 pt-5">
        {[0, 1, 2, 3].map((i) => (
          <section key={i}>
            <SkeletonBar className="mb-3 h-3 w-24" />
            <div className="rounded-2xl border border-gray-200 bg-white p-4">
              <SkeletonBar className="h-4 w-1/2" />
              <SkeletonBar className="mt-2 h-3 w-3/4" />
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
