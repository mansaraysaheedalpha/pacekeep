import { CardSkeleton, HeaderSkeleton, SkeletonBar } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main className="flex min-h-screen flex-col bg-gray-50 pb-24" aria-busy="true">
      <HeaderSkeleton />
      <div className="space-y-6 px-5 pt-5">
        {[0, 1, 2].map((i) => (
          <section key={i}>
            <SkeletonBar className="mb-2 h-3 w-16" />
            <CardSkeleton />
          </section>
        ))}
      </div>
    </main>
  );
}
