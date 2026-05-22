"use client";

import { useEffect } from "react";
import { Wordmark } from "@/components/wordmark";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Useful for Vercel logs — never surfaced to the user. The digest is the
    // production-safe correlation ID Next attaches to caught errors.
    console.error("[error.tsx]", error.digest ?? "(no digest)", error.message);
  }, [error]);

  return (
    <main
      id="main"
      className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-6 text-center"
    >
      <Wordmark className="text-2xl" />
      <h1 className="mt-8 text-xl font-semibold text-gray-900">
        Something went wrong
      </h1>
      <p className="mt-2 max-w-sm text-sm text-gray-600">
        We hit an unexpected error. The team has been notified — please try
        again.
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-6 inline-flex h-12 items-center justify-center rounded-md bg-[#2E7D45] px-5 text-base font-medium text-white shadow-sm hover:bg-[#266b3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D45] focus-visible:ring-offset-2"
      >
        Try again
      </button>
    </main>
  );
}
