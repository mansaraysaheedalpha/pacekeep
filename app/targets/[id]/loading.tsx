import { HeaderSkeleton, SkeletonBar } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main className="flex min-h-screen flex-col bg-gray-50 pb-20" aria-busy="true">
      <HeaderSkeleton />
      <section className="px-5 pt-5">
        <SkeletonBar className="h-7 w-3/4" />
        <SkeletonBar className="mt-4 h-7 w-24 rounded-full" />
      </section>
      <section className="mt-5 space-y-3 px-5">
        <SkeletonBar className="h-14 rounded-lg" />
        <SkeletonBar className="h-14 rounded-lg" />
      </section>
      <section className="mt-5 px-5">
        <SkeletonBar className="h-4 w-16" />
        <SkeletonBar className="mt-2 h-28" />
      </section>
      <section className="mt-6 px-5">
        <SkeletonBar className="h-4 w-20" />
        <div className="mt-3 space-y-3">
          <SkeletonBar className="h-10" />
          <SkeletonBar className="h-10" />
        </div>
      </section>
    </main>
  );
}
