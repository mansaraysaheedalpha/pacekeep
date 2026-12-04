"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Search, X } from "lucide-react";

// Search-as-you-type: updates ?q= 250ms after the last keystroke,
// keeping the other filters (stage, mine, due) in the URL.
export function LeadSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(initial);
  const [pending, startTransition] = useTransition();
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => {
      const p = new URLSearchParams(params.toString());
      const q = value.trim();
      if (q) p.set("q", q);
      else p.delete("q");
      const s = p.toString();
      startTransition(() => router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false }));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div role="search" className="mx-5 mt-4 flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3">
      {pending ? (
        <Loader2 className="h-4 w-4 animate-spin text-gray-400" aria-hidden />
      ) : (
        <Search className="h-4 w-4 text-gray-400" aria-hidden />
      )}
      <input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search company or contact"
        aria-label="Search leads"
        enterKeyHint="search"
        className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none"
      />
      {value ? (
        <button type="button" aria-label="Clear search" onClick={() => setValue("")} className="text-gray-400">
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
