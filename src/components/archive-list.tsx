"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { restoreActivity } from "@/lib/actions";
import { LIMITS } from "@/lib/validation";

export interface ArchiveItem {
  id: string;
  title: string;
  type: string;
  typeKey: "LND" | "NON_LND";
  dropped: string | null;
  dates: string;
  venue: string | null;
  division: string | null;
  reason: string | null;
  by: string | null;
}

type TypeTab = "ALL" | "LND" | "NON_LND";
const TABS: { key: TypeTab; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "LND", label: "L&D" },
  { key: "NON_LND", label: "Non-L&D" },
];

/**
 * The archive as a table, one row per dropped activity: what it was, when and
 * where it would have run, why it was dropped, and by whom. Search and the
 * type tabs filter in place — the whole archive is already on the page.
 * Restoring puts the activity back on the calendar as Planned; a toast
 * confirms it, and the row leaves once the server has re-rendered.
 */
export function ArchiveList({
  items,
  canRestore,
}: {
  items: ArchiveItem[];
  canRestore: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<TypeTab>("ALL");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ title: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The toast fades itself out; this also clears it when reduced motion has
  // switched the animation (and so its end event) off.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3300);
    return () => clearTimeout(t);
  }, [toast]);

  const query = q.trim().toLowerCase();
  const searched = query
    ? items.filter((a) =>
        [a.title, a.dates, a.venue ?? "", a.division ?? "", a.reason ?? "", a.by ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(query),
      )
    : items;
  const shown = tab === "ALL" ? searched : searched.filter((a) => a.typeKey === tab);

  function restore(a: ArchiveItem) {
    setError(null);
    setBusyId(a.id);
    startTransition(async () => {
      const r = await restoreActivity(a.id);
      setBusyId(null);
      if (r.ok) {
        // `n` re-keys the toast, so restoring twice in a row replays it.
        setToast((t) => ({ title: a.title, n: (t?.n ?? 0) + 1 }));
        router.refresh();
      } else {
        setError(`${a.title} could not be restored. Try again from its own page.`);
      }
    });
  }

  if (items.length === 0) {
    return (
      <div className="anim-up flex flex-col items-center gap-1.5 rounded-2xl border border-dashed border-[var(--input)] bg-card px-6 py-12 text-center">
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--status-dropped-solid)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-8">
          <path d="M3 7h18v13H3z" />
          <path d="M1 3h22v4H1zM10 12h4" />
        </svg>
        <strong className="text-base">Archive is empty</strong>
        <span className="text-[15px] text-muted-foreground">Nothing has been dropped.</span>
      </div>
    );
  }

  return (
    <>
      {error && (
        <p role="alert" className="anim-alert rounded-xl border border-[var(--conflict-border)] bg-[var(--conflict-bg)] px-4 py-3 text-[15px] text-[var(--conflict-text)]">
          {error}
        </p>
      )}

      <section className="surface anim-up overflow-hidden" style={{ animationDelay: "0.05s" }}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div role="group" aria-label="Filter by type" className="flex flex-wrap gap-1 rounded-xl bg-[var(--subtle)] p-1">
            {TABS.map((t) => {
              const on = tab === t.key;
              const n = t.key === "ALL" ? searched.length : searched.filter((a) => a.typeKey === t.key).length;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  aria-pressed={on}
                  className={`press flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-[background-color,color,box-shadow] duration-200 ${
                    on
                      ? "bg-card text-foreground shadow-[0_1px_2px_rgb(15_23_42/0.08)]"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t.label}
                  <span className="tabular-nums opacity-70">{n}</span>
                </button>
              );
            })}
          </div>

          <label className="flex h-9 w-[260px] items-center gap-2 rounded-lg border border-[var(--input)] bg-card px-2.5 focus-within:border-primary">
            <span className="sr-only">Search the archive</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="size-4 shrink-0 text-muted-foreground">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={q} maxLength={LIMITS.search}
              onChange={(e) => setQ(e.currentTarget.value)}
              placeholder="Search title, venue or reason"
              className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none"
            />
          </label>
        </div>

        {shown.length === 0 ? (
          <div className="px-6 py-12 text-center text-[15px] text-muted-foreground">
            No dropped activity matches {query ? `“${q.trim()}”` : "this filter"}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] table-fixed border-collapse text-left text-sm">
              <colgroup>
                <col className="w-[26%]" />
                <col className="w-[190px]" />
                <col />
                <col className="w-[160px]" />
                {canRestore && <col className="w-[130px]" />}
              </colgroup>
              <thead className="bg-[var(--header-bg)]">
                <tr className="border-b border-border">
                  {["Activity", "Was scheduled", "Reason for dropping", "Dropped", ...(canRestore ? [""] : [])].map((h, i) => (
                    <th key={h || i} scope="col" className="eyebrow px-5 py-3 whitespace-nowrap">
                      {h || <span className="sr-only">Actions</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((a) => (
                  <tr
                    key={a.id}
                    className="border-b border-[var(--meter-track)] align-top transition-colors last:border-b-0 hover:bg-[var(--weekend-bg)]"
                  >
                    <td className="px-5 py-5">
                      <Link href={`/activities/${a.id}`} className="block text-[15px] font-semibold leading-snug hover:text-primary">
                        {a.title}
                      </Link>
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
                        <span className="rounded-md border border-border px-1.5 text-xs">{a.type}</span>
                        {a.division}
                      </span>
                    </td>

                    <td className="px-5 py-5 tabular-nums">
                      <span className="block whitespace-nowrap">{a.dates}</span>
                      {a.venue && <span className="mt-1 block truncate text-[13px] text-muted-foreground">{a.venue}</span>}
                    </td>

                    <td className="px-5 py-5 leading-relaxed text-[var(--body-muted)]">
                      {a.reason ? `“${a.reason}”` : <span className="text-muted-foreground">No reason recorded</span>}
                    </td>

                    <td className="px-5 py-5">
                      <span className="block whitespace-nowrap tabular-nums">{a.dropped ?? "—"}</span>
                      <span className="mt-1 block truncate text-[13px] text-muted-foreground" title={a.by ?? undefined}>
                        {a.by ?? "no user recorded"}
                      </span>
                    </td>

                    {canRestore && (
                      <td className="px-5 py-5 text-right">
                        <button
                          type="button"
                          onClick={() => restore(a)}
                          disabled={pending}
                          className="press inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[13px] font-semibold whitespace-nowrap text-primary transition-colors hover:border-primary hover:bg-accent disabled:opacity-55"
                        >
                          {busyId === a.id ? (
                            <span aria-hidden="true" className="anim-spin size-3.5 rounded-full border-2 border-current border-t-transparent" />
                          ) : (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-3.5">
                              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                              <path d="M3 3v5h5" />
                            </svg>
                          )}
                          {busyId === a.id ? "Restoring…" : "Restore"}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="border-t border-border px-4 py-2.5 text-[13px] text-muted-foreground">
          Showing {shown.length} of {items.length} · restoring puts an activity back on the calendar as Planned
        </p>
      </section>

      {toast && (
        <div
          key={toast.n}
          role="status"
          className="anim-toast fixed bottom-7 left-1/2 z-50 flex w-[min(380px,calc(100vw-32px))] -translate-x-1/2 items-center gap-2.5 rounded-xl bg-[#0f172a] px-[18px] py-3.5 text-[15px] text-white shadow-[0_16px_32px_-16px_rgb(15_23_42/0.6)]"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="#86efac" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-[18px] shrink-0">
            <path d="M5 12l5 5 9-10" />
          </svg>
          <span>
            <strong>{toast.title}</strong> is back on the calendar as Planned.
          </span>
        </div>
      )}
    </>
  );
}
