import { CardSkeleton, HeaderSkeleton, SkeletonBar } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main className="flex min-h-screen flex-col bg-gray-50 pb-24" aria-busy="true">
      <HeaderSkeleton />
      <section className="px-5 pt-5">
        <SkeletonBar className="h-6 w-3/4" />
        <SkeletonBar className="mt-2 h-4 w-32" />
      </section>
      <section className="mt-5 grid grid-cols-4 gap-2 px-5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border border-gray-200 bg-white px-3 py-3">
            <SkeletonBar className="h-6 w-6" />
            <SkeletonBar className="mt-2 h-3 w-12" />
          </div>
        ))}
      </section>
      <section className="mt-5 px-5">
        <div className="flex gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <SkeletonBar key={i} className="h-8 w-20 rounded-full" />
          ))}
        </div>
      </section>
      <section className="mt-4 space-y-2.5 px-5">
        {[0, 1, 2].map((i) => (
          <CardSkeleton key={i} />
        ))}
      </section>
    </main>
  );
}
