"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LIMITS } from "@/lib/validation";

const TYPES = [
  { value: "", label: "All types" },
  { value: "date", label: "Date" },
  { value: "venue", label: "Venue" },
  { value: "participant", label: "Participant" },
];

/**
 * Search and type filter for the Conflicts table. Both write to the URL, so the
 * page stays a Server Component and a filtered view is still a link. The type
 * applies as soon as it is picked; search applies on Enter.
 */
export function ConflictFilters({
  show,
  kind,
  q,
}: {
  show: string | null;
  kind: string | null;
  q: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(q);

  function go(next: { kind?: string | null; q?: string }) {
    const params = new URLSearchParams();
    if (show) params.set("show", show);
    const k = next.kind !== undefined ? next.kind : kind;
    const s = next.q !== undefined ? next.q : q;
    if (k) params.set("kind", k);
    if (s.trim()) params.set("q", s.trim());
    const qs = params.toString();
    startTransition(() => {
      router.push(qs ? `/conflicts?${qs}` : "/conflicts", { scroll: false });
    });
  }

  return (
    <div className="flex items-center gap-2" aria-busy={pending}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          go({ q: text });
        }}
        className="flex h-9 w-full items-center sm:w-[230px] gap-2 rounded-lg border border-[var(--input)] bg-card px-2.5 focus-within:border-primary"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="size-4 shrink-0 text-muted-foreground">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <label htmlFor="conflict-q" className="sr-only">
          Search activity or venue
        </label>
        <input
          id="conflict-q"
          type="search"
          value={text} maxLength={LIMITS.search}
          onChange={(e) => setText(e.currentTarget.value)}
          placeholder="Search activity or venue"
          className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none"
        />
        {q && (
          <button
            type="button"
            onClick={() => {
              setText("");
              go({ q: "" });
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

      <label htmlFor="conflict-kind" className="sr-only">
        Conflict type
      </label>
      <select
        id="conflict-kind"
        value={kind ?? ""}
        onChange={(e) => go({ kind: e.currentTarget.value || null })}
        className="h-9 rounded-lg border border-[var(--input)] bg-card px-2.5 text-sm focus:border-primary focus:outline-none"
      >
        {TYPES.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
    </div>
  );
}
