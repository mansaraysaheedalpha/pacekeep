"use client";

export function OfflineRetry() {
  return (
    <button
      type="button"
      onClick={() => location.reload()}
      className="mt-6 inline-flex h-12 items-center justify-center rounded-md bg-[#2E7D45] px-5 text-base font-medium text-white shadow-sm hover:bg-[#266b3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D45] focus-visible:ring-offset-2"
    >
      Retry
    </button>
  );
}
