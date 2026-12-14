"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { LIMITS } from "@/lib/validation";

/**
 * A compact search box for a filtered table. Writes `?q=` on Enter and keeps
 * every other query parameter, so tabs and sorting survive a search.
 */
export function TableSearch({ placeholder }: { placeholder: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const current = params.get("q") ?? "";
  const [text, setText] = useState(current);
  const [pending, startTransition] = useTransition();

  function go(value: string) {
    const next = new URLSearchParams(params.toString());
    if (value.trim()) next.set("q", value.trim());
    else next.delete("q");
    const qs = next.toString();
    startTransition(() => {
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    });
  }

  return (
    <form
      role="search"
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        go(text);
      }}
      className="flex h-9 w-full items-center sm:w-[240px] gap-2 rounded-lg border border-[var(--input)] bg-card px-2.5 focus-within:border-primary"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="size-4 shrink-0 text-muted-foreground">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>
      <input
        type="search"
        aria-label={placeholder}
        value={text} maxLength={LIMITS.search}
        onChange={(e) => setText(e.currentTarget.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none"
      />
      {current && (
        <button
          type="button"
          onClick={() => {
            setText("");
            go("");
          }}
          aria-label="Clear search"
          className="text-muted-foreground hover:text-foreground"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" className="size-3.5">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      )}
    </form>
  );
}
