import Link from "next/link";
import type { Metadata } from "next";
import { Wordmark } from "@/components/wordmark";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <main
      id="main"
      className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-6 text-center"
    >
      <Wordmark className="text-2xl" />
      <h1 className="mt-8 text-xl font-semibold text-gray-900">
        We couldn&apos;t find that page
      </h1>
      <p className="mt-2 max-w-sm text-sm text-gray-600">
        The link may have moved, or the page might never have existed. Head
        back to your Current Plan to keep going.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex h-12 items-center justify-center rounded-md bg-[#2E7D45] px-5 text-base font-medium text-white shadow-sm hover:bg-[#266b3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D45] focus-visible:ring-offset-2"
      >
        Go home
      </Link>
    </main>
  );
}
