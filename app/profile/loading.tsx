import { HeaderSkeleton, SkeletonBar } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main className="flex min-h-screen flex-col bg-gray-50 pb-20" aria-busy="true">
      <HeaderSkeleton />
      <section className="flex flex-col items-center px-5 pt-6">
        <SkeletonBar className="h-12 w-12 rounded-full" />
        <SkeletonBar className="mt-3 h-5 w-32" />
        <SkeletonBar className="mt-2 h-3 w-40" />
      </section>
      <div className="mt-6 space-y-6 px-5">
        {[0, 1, 2].map((i) => (
          <section key={i}>
            <SkeletonBar className="mb-3 h-3 w-20" />
            <div className="space-y-2">
              <SkeletonBar className="h-12 rounded-2xl" />
              <SkeletonBar className="h-12 rounded-2xl" />
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
