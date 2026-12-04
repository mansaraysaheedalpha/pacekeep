import { CardSkeleton, HeaderSkeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm space-y-3 bg-gray-50 px-5 pt-6">
      <HeaderSkeleton />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
    </main>
  );
}
