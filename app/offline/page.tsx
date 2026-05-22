import type { Metadata } from "next";
import { Wordmark } from "@/components/wordmark";
import { OfflineRetry } from "./offline-retry";

export const metadata: Metadata = { title: "Offline" };

export default function OfflinePage() {
  return (
    <main
      id="main"
      className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-6 text-center"
    >
      <Wordmark className="text-2xl" />
      <h1 className="mt-8 text-xl font-semibold text-gray-900">
        You&apos;re offline
      </h1>
      <p className="mt-2 max-w-sm text-sm text-gray-600">
        Pacekeep needs an internet connection to load your plans and targets.
        Please reconnect and try again.
      </p>
      <OfflineRetry />
    </main>
  );
}
