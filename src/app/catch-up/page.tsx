import Link from "next/link";

import { TableSearch } from "@/components/table-search";
import { summarise, toCatchUpRow, type CatchUpRow } from "@/lib/catch-up";
import { formatDate, formatDateRange } from "@/lib/format";
import { requireUser } from "@/lib/authz";
import { listCatchUpPlan } from "@/lib/queries";

export const dynamic = "force-dynamic";

const MS_PER_DAY = 86_400_000;

type Timing = "upcoming" | "underway" | "overdue";
const TABS: { key: Timing | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "upcoming", label: "Upcoming" },
  { key: "overdue", label: "Overdue" },
];
type Sort = "date" | "slip";

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "+35 days", "3 days earlier", "same start". */
function shiftLabel(d: number): string {
  if (d === 0) return "same start";
  if (d > 0) return `+${plural(d, "day", "days")}`;
  return `${plural(-d, "day", "days")} earlier`;
}

/**
 * Where the activity's current schedule sits relative to today. A Rescheduled
 * activity whose new dates have passed is overdue: it was either held and
 * should be marked Conducted, or slipped again and was never recorded.
 */
function timing(r: CatchUpRow, today: Date): Timing {
  if (r.current.end < today) return "overdue";
  if (r.current.start <= today) return "underway";
  return "upcoming";
}

function whenLabel(r: CatchUpRow, t: Timing, today: Date): string {
  if (t === "overdue") {
    const d = Math.round((today.getTime() - r.current.end.getTime()) / MS_PER_DAY);
    return `ended ${plural(d, "day", "days")} ago`;
  }
  if (t === "underway") return "under way";
  const d = Math.round((r.current.start.getTime() - today.getTime()) / MS_PER_DAY);
  return d === 1 ? "tomorrow" : `in ${d} days`;
}

/**
 * The catch-up plan is not a separate document — it is the accumulated
 * RescheduleRecord rows. An activity can slip more than once, and each slip
 * keeps its own reason, which is why these are rows rather than two columns.
 *
 * A table, one row per postponed activity: where it was first booked, where it
 * sits now, how far it slipped, and every move with its reason. Tabs, search
 * and sort live in the URL, so a filtered view is a link.
 */
export default async function CatchUpPage({ searchParams }: PageProps<"/catch-up">) {
  await requireUser();
  const params = await searchParams;

  const show = TABS.some((t) => t.key === params.show) ? (params.show as Timing | "all") : "all";
  const sort: Sort = params.sort === "slip" ? "slip" : "date";
  const q = typeof params.q === "string" ? params.q.trim().toLowerCase() : "";

  const now = new Date();
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));

  const all = (await listCatchUpPlan()).map(toCatchUpRow);
  const summary = summarise(all);

  const withTiming = all.map((r) => ({ row: r, t: timing(r, today) }));
  const pool = withTiming.filter(
    ({ row }) =>
      !q ||
      row.title.toLowerCase().includes(q) ||
      (row.venueName ?? "").toLowerCase().includes(q) ||
      row.moves.some((m) => m.reason.toLowerCase().includes(q)),
  );
  // "Upcoming" includes activities already under way: both still lie ahead of
  // their reporting, unlike the overdue ones.
  const inTab = (t: Timing, key: Timing | "all") =>
    key === "all" || (key === "upcoming" ? t !== "overdue" : t === key);
  const rows = pool
    .filter(({ t }) => inTab(t, show))
    .sort((a, b) =>
      sort === "slip"
        ? b.row.slipDays - a.row.slipDays
        : a.row.current.start.getTime() - b.row.current.start.getTime(),
    );

  const overdue = withTiming.filter(({ t }) => t === "overdue").length;

  function href(change: { show?: Timing | "all"; sort?: Sort }) {
    const p = new URLSearchParams();
    const s = change.show ?? show;
    const so = change.sort ?? sort;
    if (s !== "all") p.set("show", s);
    if (so !== "date") p.set("sort", so);
    if (typeof params.q === "string" && params.q.trim()) p.set("q", params.q.trim());
    const qs = p.toString();
    return qs ? `/catch-up?${qs}` : "/catch-up";
  }

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-5">
      <div className="anim-up flex flex-col gap-2">
        <h1 className="text-[32px] leading-tight sm:text-[38px]">Catch-up Plan</h1>
        <p className="max-w-[640px] text-base leading-relaxed text-[var(--body-muted)]">
          Every postponed activity: where it was first booked, each move and its
          reason, and where it sits now.
        </p>
        {all.length > 0 && (
          <p className="text-sm text-muted-foreground tabular-nums">
            {plural(summary.activities, "activity", "activities")} postponed ·{" "}
            {plural(summary.postponements, "move", "moves")} in all · average slip{" "}
            {summary.averageSlip === null ? "—" : plural(summary.averageSlip, "day", "days")}
          </p>
        )}
      </div>

      {overdue > 0 && (
        <Link
          href={href({ show: "overdue" })}
          className="anim-up flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[var(--status-rescheduled-border)] bg-[var(--status-rescheduled-wash)] px-4 py-3 text-[15px] text-[var(--status-rescheduled)] hover:bg-[var(--status-rescheduled-bg)]"
        >
          <span aria-hidden="true" className="size-2.5 rounded-full bg-[var(--status-rescheduled-solid)]" />
          <strong>
            {plural(overdue, "activity has", "activities have")} passed {overdue === 1 ? "its" : "their"} new dates
          </strong>
          <span>Mark {overdue === 1 ? "it" : "them"} Conducted, or reschedule again.</span>
          <span className="ml-auto font-semibold">Review →</span>
        </Link>
      )}

      {all.length === 0 ? (
        <div className="anim-up flex flex-col items-center gap-1.5 rounded-2xl border border-dashed border-[var(--input)] bg-card px-6 py-12 text-center">
          <strong className="text-base">Nothing postponed</strong>
          <span className="text-[15px] text-muted-foreground">
            Rescheduling an activity adds it here automatically.
          </span>
        </div>
      ) : (
        <section className="surface anim-up overflow-hidden" style={{ animationDelay: "0.05s" }}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <nav aria-label="Filter by timing" className="flex flex-wrap gap-1 rounded-xl bg-[var(--subtle)] p-1">
              {TABS.map((t) => {
                const on = show === t.key;
                const n = pool.filter((p) => inTab(p.t, t.key)).length;
                return (
                  <Link
                    key={t.key}
                    href={href({ show: t.key })}
                    scroll={false}
                    aria-current={on ? "page" : undefined}
                    className={`press flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-[background-color,color,box-shadow] duration-200 ${
                      on
                        ? "bg-card text-foreground shadow-[0_1px_2px_rgb(15_23_42/0.08)]"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {t.key === "overdue" && n > 0 && (
                      <span aria-hidden="true" className="size-2 rounded-full bg-[var(--status-rescheduled-solid)]" />
                    )}
                    {t.label}
                    <span className="tabular-nums opacity-70">{n}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                Sort
                {(["date", "slip"] as const).map((s) => (
                  <Link
                    key={s}
                    href={href({ sort: s })}
                    scroll={false}
                    aria-current={sort === s ? "true" : undefined}
                    className={`rounded-md px-2 py-1 font-semibold ${
                      sort === s ? "bg-[var(--subtle)] text-foreground" : "hover:text-foreground"
                    }`}
                  >
                    {s === "date" ? "Next date" : "Biggest slip"}
                  </Link>
                ))}
              </span>
              <TableSearch placeholder="Search activity, venue or reason" />
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="px-6 py-12 text-center text-[15px] text-muted-foreground">
              {show === "overdue" && !q
                ? "No overdue activities. Every rescheduled activity is still ahead."
                : "No postponed activities match these filters."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] table-fixed border-collapse text-left text-sm">
                <colgroup>
                  <col className="w-[26%]" />
                  <col className="w-[140px]" />
                  <col className="w-[150px]" />
                  <col className="w-[110px]" />
                  <col />
                </colgroup>
                <thead className="bg-[var(--header-bg)]">
                  <tr className="border-b border-border">
                    {["Activity", "First booked", "Now", "Slipped", "Moves and reasons"].map((h) => (
                      <th key={h} scope="col" className="eyebrow px-4 py-2.5 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ row, t }) => (
                    <PlanRow key={row.id} r={row} t={t} today={today} />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="border-t border-border px-4 py-2.5 text-[13px] text-muted-foreground">
            Showing {rows.length} of {all.length} · each new schedule was re-run through the date
            conflict check when it was entered
          </p>
        </section>
      )}
    </div>
  );
}

function PlanRow({ r, t, today }: { r: CatchUpRow; t: Timing; today: Date }) {
  const meta = [r.divisionAcronym, r.venueName].filter(Boolean).join(" · ");
  const isOverdue = t === "overdue";

  return (
    <tr
      className={`border-b border-[var(--meter-track)] align-top transition-colors last:border-b-0 hover:bg-[var(--weekend-bg)] ${
        isOverdue ? "shadow-[inset_3px_0_0_var(--status-rescheduled-solid)]" : ""
      }`}
    >
      <td className="px-4 py-3">
        <Link href={`/activities/${r.id}`} className="block font-semibold leading-snug hover:text-primary">
          {r.title}
        </Link>
        {meta && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{meta}</span>}
        {isOverdue && (
          <Link
            href={`/activities/${r.id}#status-actions`}
            className="mt-1.5 inline-block text-xs font-semibold text-primary hover:text-[var(--primary-hover)]"
          >
            Update status →
          </Link>
        )}
      </td>

      <td className="px-4 py-3 text-muted-foreground tabular-nums">
        <span className="whitespace-nowrap line-through decoration-[var(--status-rescheduled-border)]">
          {formatDateRange(r.original.start, r.original.end)}
        </span>
      </td>

      <td className="px-4 py-3 tabular-nums">
        <span className="block font-semibold whitespace-nowrap">
          {formatDateRange(r.current.start, r.current.end)}
        </span>
        <span
          className={`block text-xs ${
            isOverdue ? "font-semibold text-[var(--status-rescheduled)]" : "text-muted-foreground"
          }`}
        >
          {whenLabel(r, t, today)}
        </span>
      </td>

      <td className="px-4 py-3">
        <span className="figure block text-base font-semibold whitespace-nowrap text-[var(--status-rescheduled)]">
          {plural(r.slipDays, "day", "days")}
        </span>
        <span className="block text-xs text-muted-foreground">
          {plural(r.moves.length, "move", "moves")}
        </span>
      </td>

      <td className="px-4 py-3">
        <ol className="flex flex-col gap-2">
          {r.moves.map((m, i) => (
            <li key={m.id} className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-1.5">
              <span className="pt-px text-xs font-bold text-muted-foreground tabular-nums">{i + 1}.</span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="whitespace-nowrap tabular-nums">
                    to {formatDateRange(m.to.start, m.to.end)}
                  </span>
                  <span className="rounded bg-[var(--status-rescheduled-bg)] px-1.5 text-xs font-semibold text-[var(--status-rescheduled)] tabular-nums">
                    {shiftLabel(m.shiftDays)}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    recorded {formatDate(m.recordedAt)}
                  </span>
                </span>
                <span className="block text-[13px] leading-snug text-[var(--body-muted)]">
                  “{m.reason}”
                </span>
              </span>
            </li>
          ))}
        </ol>
      </td>
    </tr>
  );
}
