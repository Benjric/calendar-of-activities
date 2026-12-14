import Link from "next/link";

import { TableSearch } from "@/components/table-search";
import { summarise, toCatchUpRow, type CatchUpRow } from "@/lib/catch-up";
import { formatDate, formatDateRange } from "@/lib/format";
import { canManageActivities, requireUser } from "@/lib/authz";
import { listCatchUpPlan } from "@/lib/queries";
import { LIMITS } from "@/lib/validation";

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
  const user = await requireUser();
  // Only managers can change a status; everyone else just sees what is late.
  const canManage = canManageActivities(user.role);
  const params = await searchParams;

  const show = TABS.some((t) => t.key === params.show) ? (params.show as Timing | "all") : "all";
  const sort: Sort = params.sort === "slip" ? "slip" : "date";
  const q = typeof params.q === "string" ? params.q.trim().slice(0, LIMITS.search).toLowerCase() : "";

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

  const overdueRows = withTiming.filter(({ t }) => t === "overdue").map(({ row }) => row);
  const overdue = overdueRows.length;

  /* Where the banner's button goes. One overdue activity: straight to it (its
     status controls, for a manager). Several: narrow the table to them — and
     no button once the table already shows only those. */
  const bannerAction =
    overdue === 1
      ? {
          href: `/activities/${overdueRows[0].id}${canManage ? "#status-actions" : ""}`,
          label: canManage ? "Update status →" : "View activity →",
        }
      : show !== "overdue"
        ? { href: href({ show: "overdue" }), label: `Show ${overdue === 2 ? "both" : `all ${overdue}`} →` }
        : null;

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
        <div
          role="status"
          className="anim-up flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[var(--status-rescheduled-border)] bg-[var(--status-rescheduled-wash)] px-4 py-3 text-[15px] text-[var(--status-rescheduled)]"
        >
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-[var(--status-rescheduled-solid)]" />
          <strong>
            {overdue === 1
              ? `“${overdueRows[0].title}” has passed its new dates`
              : `${overdue} activities have passed their new dates`}
          </strong>
          <span>
            {canManage
              ? `Mark ${overdue === 1 ? "it" : "them"} Conducted, or reschedule again.`
              : "Waiting for a status update from the program manager."}
          </span>
          {bannerAction && (
            <Link
              href={bannerAction.href}
              className="ml-auto rounded-lg border border-[var(--status-rescheduled-border)] bg-card px-3 py-1.5 text-sm font-semibold hover:bg-[var(--status-rescheduled-bg)]"
            >
              {bannerAction.label}
            </Link>
          )}
        </div>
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
              <table className="stack-rows w-full min-w-[980px] table-fixed border-collapse text-left text-sm">
                <colgroup>
                  <col className="w-[24%]" />
                  <col className="w-[150px]" />
                  <col className="w-[160px]" />
                  <col className="w-[120px]" />
                  <col />
                </colgroup>
                <thead className="bg-[var(--header-bg)]">
                  <tr className="border-b border-border">
                    {["Activity", "First booked", "Now", "Slipped", "Moves and reasons"].map((h) => (
                      <th key={h} scope="col" className="eyebrow px-5 py-3 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ row, t }) => (
                    <PlanRow key={row.id} r={row} t={t} today={today} canManage={canManage} />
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

function PlanRow({
  r,
  t,
  today,
  canManage,
}: {
  r: CatchUpRow;
  t: Timing;
  today: Date;
  canManage: boolean;
}) {
  const meta = [r.divisionAcronym, r.venueName].filter(Boolean).join(" · ");
  const isOverdue = t === "overdue";

  return (
    <tr
      className={`border-b border-[var(--meter-track)] align-top transition-colors last:border-b-0 hover:bg-[var(--weekend-bg)] ${
        isOverdue ? "shadow-[inset_3px_0_0_var(--status-rescheduled-solid)]" : ""
      }`}
    >
      <td data-label="" className="px-5 py-5">
        <Link href={`/activities/${r.id}`} className="block text-[15px] font-semibold leading-snug hover:text-primary">
          {r.title}
        </Link>
        {meta && <span className="mt-1 block text-[13px] text-muted-foreground">{meta}</span>}
        {isOverdue && canManage && (
          <Link
            href={`/activities/${r.id}#status-actions`}
            className="mt-3 inline-flex items-center rounded-md border border-border px-2.5 py-1 text-xs font-semibold text-primary hover:bg-accent"
          >
            Update status →
          </Link>
        )}
      </td>

      <td data-label="First booked" className="px-5 py-5 text-muted-foreground tabular-nums">
        <span className="whitespace-nowrap line-through decoration-[var(--status-rescheduled-border)]">
          {formatDateRange(r.original.start, r.original.end)}
        </span>
      </td>

      <td data-label="Now" className="px-5 py-5 tabular-nums">
        <span className="block text-[15px] font-semibold whitespace-nowrap">
          {formatDateRange(r.current.start, r.current.end)}
        </span>
        <span
          className={`mt-1 block text-[13px] ${
            isOverdue ? "font-semibold text-[var(--status-rescheduled)]" : "text-muted-foreground"
          }`}
        >
          {whenLabel(r, t, today)}
        </span>
      </td>

      <td data-label="Slipped" className="px-5 py-5">
        <span className="figure block text-lg leading-tight font-semibold whitespace-nowrap text-[var(--status-rescheduled)]">
          {plural(r.slipDays, "day", "days")}
        </span>
        <span className="mt-1 block text-[13px] text-muted-foreground">
          {plural(r.moves.length, "move", "moves")}
        </span>
      </td>

      <td data-label="Moves" className="px-5 py-5">
        {/* Each move as a step on a rail, so two moves read as two events. */}
        <ol className="flex flex-col">
          {r.moves.map((m, i) => {
            const last = i === r.moves.length - 1;
            return (
              <li key={m.id} className={`relative grid grid-cols-[22px_minmax(0,1fr)] gap-x-3 ${last ? "" : "pb-4"}`}>
                <span aria-hidden="true" className="relative flex justify-center">
                  {!last && <span className="absolute top-6 -bottom-0 w-px bg-[var(--status-rescheduled-border)] opacity-50" />}
                  <span className="relative grid size-[22px] place-items-center rounded-full bg-[var(--status-rescheduled-bg)] text-[11px] font-bold text-[var(--status-rescheduled)] tabular-nums">
                    {i + 1}
                  </span>
                </span>
                <div className="min-w-0 pt-0.5">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-semibold whitespace-nowrap tabular-nums">
                      Moved to {formatDateRange(m.to.start, m.to.end)}
                    </span>
                    <span className="rounded-md bg-[var(--status-rescheduled-bg)] px-1.5 py-0.5 text-xs font-semibold text-[var(--status-rescheduled)] tabular-nums">
                      {shiftLabel(m.shiftDays)}
                    </span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-[var(--body-muted)]">“{m.reason}”</p>
                  <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                    Recorded {formatDate(m.recordedAt)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </td>
    </tr>
  );
}
