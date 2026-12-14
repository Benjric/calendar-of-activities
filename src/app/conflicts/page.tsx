import Link from "next/link";

import { ConflictFilters } from "@/components/conflict-filters";
import { MARK } from "@/components/status-badge";
import { requireManagerPage } from "@/lib/authz";
import {
  reviewConflicts,
  type ActivitySnapshot,
  type Collision,
  type ReviewedActivity,
  type ReviewedOverride,
} from "@/lib/conflict-review";
import { prisma } from "@/lib/db";
import { formatDate, formatDateRange, STATUS_LABEL } from "@/lib/format";
import { LIMITS } from "@/lib/validation";

export const dynamic = "force-dynamic";

const KIND_LABEL = {
  DATE: "Date",
  VENUE: "Venue",
  PARTICIPANT: "Participant",
} as const;
type Kind = keyof typeof KIND_LABEL;
const KINDS = Object.keys(KIND_LABEL) as Kind[];

type RowState = "live" | "resolved" | "past";
const STATES: { key: RowState | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "live", label: "Still colliding" },
  { key: "resolved", label: "Resolved" },
  { key: "past", label: "Past" },
];
const STATE_RANK: Record<RowState, number> = { live: 0, resolved: 1, past: 2 };

const MS_PER_DAY = 86_400_000;

const ACTIVITY_SELECT = {
  id: true,
  title: true,
  startDate: true,
  endDate: true,
  status: true,
  archivedAt: true,
  venueId: true,
  venue: { select: { name: true } },
} as const;

function snapshot<T extends { venue: { name: string } | null }>(
  a: T,
): Omit<T, "venue"> & { venueName: string | null } {
  const { venue, ...rest } = a;
  return { ...rest, venueName: venue?.name ?? null };
}

/** One table row: a single accepted conflict and the activity that accepted it. */
interface Row {
  activity: ReviewedActivity["activity"];
  override: ReviewedOverride;
  state: RowState;
}

/**
 * Every conflict someone knowingly booked over, re-checked against today.
 *
 * The spec lets all three checks be waved through, which is correct — but
 * without this page the decision is made and then forgotten. This is the answer
 * to "who approved this double-booking?" months later, and, because each
 * recorded collision is re-tested against the current calendar, it also says
 * which of those decisions still matter.
 *
 * A table, one row per accepted conflict, so the list can be scanned and
 * narrowed. Every filter lives in the URL (`?show=live&kind=venue&q=…`), so a
 * filtered view is a link and the page stays a Server Component.
 */
export default async function ConflictsPage({ searchParams }: PageProps<"/conflicts">) {
  await requireManagerPage();
  const params = await searchParams;

  const show = STATES.some((s) => s.key === params.show) ? (params.show as RowState | "all") : "all";
  const rawKind = typeof params.kind === "string" ? params.kind.toUpperCase() : "";
  const kind = (KINDS as string[]).includes(rawKind) ? (rawKind as Kind) : null;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, LIMITS.search) : "";

  const overrides = await prisma.conflictOverride.findMany({
    where: { activity: { archivedAt: null } },
    include: {
      activity: {
        select: {
          ...ACTIVITY_SELECT,
          leadDivision: { select: { acronym: true, name: true } },
        },
      },
      overriddenBy: { select: { name: true, email: true } },
    },
    orderBy: { overriddenAt: "desc" },
  });

  // The activities each override collided with, as they are now.
  const otherIds = [...new Set(overrides.flatMap((o) => o.conflictingActivityIds))];
  const otherRows = otherIds.length
    ? await prisma.activity.findMany({ where: { id: { in: otherIds } }, select: ACTIVITY_SELECT })
    : [];
  const others = new Map<string, ActivitySnapshot>(otherRows.map((r) => [r.id, snapshot(r)]));

  const now = new Date();
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));

  const reviewed = reviewConflicts(
    overrides.map((o) => ({ ...o, activity: snapshot(o.activity) })),
    others,
    today,
  );

  // reviewConflicts already orders activities (live, resolved, past; soonest
  // first); the stable sort by state keeps that order inside each group.
  const allRows: Row[] = reviewed
    .flatMap((r) =>
      r.overrides.map((o) => ({
        activity: r.activity,
        override: o,
        state: (r.bucket === "past" ? "past" : o.live ? "live" : "resolved") as RowState,
      })),
    )
    .sort((x, y) => STATE_RANK[x.state] - STATE_RANK[y.state]);

  // Type and search narrow the pool; the status tabs count within it.
  const needle = q.toLowerCase();
  const pool = allRows.filter(
    (r) =>
      (!kind || r.override.kind === kind) &&
      (!needle ||
        r.activity.title.toLowerCase().includes(needle) ||
        r.override.collisions.some((c) => c.other?.title.toLowerCase().includes(needle)) ||
        (r.activity.venueName ?? "").toLowerCase().includes(needle)),
  );
  const rows = show === "all" ? pool : pool.filter((r) => r.state === show);
  const count = (s: RowState | "all") =>
    s === "all" ? pool.length : pool.filter((r) => r.state === s).length;

  const liveRows = allRows.filter((r) => r.state === "live");
  const liveActivities = new Set(liveRows.map((r) => r.activity.id)).size;
  const nextClash = liveRows[0]?.activity.startDate;

  function tabHref(s: RowState | "all") {
    const p = new URLSearchParams();
    if (s !== "all") p.set("show", s);
    if (kind) p.set("kind", kind.toLowerCase());
    if (q) p.set("q", q);
    const qs = p.toString();
    return qs ? `/conflicts?${qs}` : "/conflicts";
  }

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-5">
      <div className="anim-up flex flex-col gap-2">
        <h1 className="text-[32px] leading-tight sm:text-[36px]">Accepted conflicts</h1>
        <p className="max-w-[640px] text-base leading-relaxed text-[var(--body-muted)]">
          Bookings someone chose to continue past a date, venue or participant
          clash, re-checked against today&apos;s calendar.
        </p>
      </div>

      {liveActivities > 0 && (
        <Link
          href={tabHref("live")}
          className="anim-up flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[var(--conflict-border)] bg-[var(--conflict-wash)] px-4 py-3 text-[15px] text-[var(--conflict-text)] hover:bg-[var(--conflict-bg)]"
        >
          <span aria-hidden="true" className="size-2.5 rounded-full bg-[var(--conflict)]" />
          <strong>
            {liveActivities} {liveActivities === 1 ? "activity is" : "activities are"} still colliding
          </strong>
          {nextClash && <span>Next clash {formatDate(nextClash)}</span>}
          <span className="ml-auto font-semibold">Review →</span>
        </Link>
      )}

      {allRows.length === 0 ? (
        <div className="anim-up flex flex-col items-center gap-1.5 rounded-2xl border border-dashed border-[var(--input)] bg-card px-6 py-10 text-center">
          <svg viewBox="0 0 24 24" fill="none" stroke="var(--status-conducted-solid)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-8">
            <circle cx="12" cy="12" r="9" />
            <path d="M8 12l3 3 5-6" />
          </svg>
          <strong className="text-base">No accepted conflicts</strong>
          <span className="text-[15px] text-muted-foreground">
            Nothing on the active calendar was booked over a collision.
          </span>
        </div>
      ) : (
        <section className="surface anim-up overflow-hidden" style={{ animationDelay: "0.05s" }}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <nav aria-label="Filter by status" className="flex flex-wrap gap-1 rounded-xl bg-[var(--subtle)] p-1">
              {STATES.map((s) => {
                const on = show === s.key;
                const n = count(s.key);
                return (
                  <Link
                    key={s.key}
                    href={tabHref(s.key)}
                    scroll={false}
                    aria-current={on ? "page" : undefined}
                    className={`press flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-[background-color,color,box-shadow] duration-200 ${
                      on
                        ? "bg-card text-foreground shadow-[0_1px_2px_rgb(15_23_42/0.08)]"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {s.key === "live" && n > 0 && (
                      <span aria-hidden="true" className="size-2 rounded-full bg-[var(--conflict)]" />
                    )}
                    {s.label}
                    <span className="tabular-nums opacity-70">{n}</span>
                  </Link>
                );
              })}
            </nav>

            <ConflictFilters
              show={show === "all" ? null : show}
              kind={kind?.toLowerCase() ?? null}
              q={q}
            />
          </div>

          {rows.length === 0 ? (
            <div className="px-6 py-12 text-center text-[15px] text-muted-foreground">
              {show === "live" && !kind && !q
                ? "Nothing is colliding right now."
                : "No accepted conflicts match these filters."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="stack-rows w-full min-w-[900px] table-fixed border-collapse text-left text-sm">
                <colgroup>
                  <col className="w-[140px]" />
                  <col />
                  <col className="w-[150px]" />
                  <col className="w-[100px]" />
                  <col className="w-[30%]" />
                  <col className="w-[150px]" />
                </colgroup>
                <thead className="bg-[var(--header-bg)]">
                  <tr className="border-b border-border">
                    {["Status", "Activity", "Dates", "Type", "Collided with", "Accepted"].map((h) => (
                      <th key={h} scope="col" className="eyebrow px-4 py-2.5 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <TableRow key={r.override.id} row={r} today={today} />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="border-t border-border px-4 py-2.5 text-[13px] text-muted-foreground">
            Showing {rows.length} of {allRows.length}
          </p>
        </section>
      )}
    </div>
  );
}

const STATE_PILL: Record<RowState, { label: string; cls: string }> = {
  live: {
    label: "Still colliding",
    cls: "border-[var(--conflict-border)] bg-[var(--conflict-bg)] text-[var(--conflict-text)]",
  },
  resolved: {
    label: "Resolved",
    cls: "border-[var(--status-conducted-border)] bg-[var(--status-conducted-bg)] text-[var(--status-conducted)]",
  },
  past: {
    label: "Past",
    cls: "border-border bg-[var(--subtle)] text-muted-foreground",
  },
};

/** "in 5 days", "under way", "ended". */
function whenLabel(a: { startDate: Date; endDate: Date }, today: Date): string {
  if (a.endDate < today) return "ended";
  if (a.startDate <= today) return "under way";
  const d = Math.round((a.startDate.getTime() - today.getTime()) / MS_PER_DAY);
  return d === 1 ? "tomorrow" : `in ${d} days`;
}

function TableRow({ row, today }: { row: Row; today: Date }) {
  const { activity: a, override: o, state } = row;
  const pill = STATE_PILL[state];
  const live = state === "live";
  const meta = [
    `${MARK[a.status]} ${STATUS_LABEL[a.status]}`,
    a.venueName,
    a.divisionLabel,
  ]
    .filter(Boolean)
    .join(" · ");
  const canReschedule = live && (a.status === "PLANNED" || a.status === "RESCHEDULED");

  return (
    <tr
      className={`border-b border-[var(--meter-track)] align-top transition-colors last:border-b-0 hover:bg-[var(--weekend-bg)] ${
        live ? "shadow-[inset_3px_0_0_var(--conflict)]" : ""
      }`}
    >
      <td data-label="Status" className="px-4 py-3">
        <span className={`inline-flex h-6 items-center rounded-md border px-2 text-xs font-bold whitespace-nowrap ${pill.cls}`}>
          {pill.label}
        </span>
        {canReschedule && (
          <Link
            href={`/activities/${a.id}#status-actions`}
            className="mt-1.5 block text-xs font-semibold text-primary hover:text-[var(--primary-hover)]"
          >
            Reschedule →
          </Link>
        )}
      </td>

      <td data-label="Activity" className="px-4 py-3">
        <Link href={`/activities/${a.id}`} className="block truncate font-semibold hover:text-primary" title={a.title}>
          {a.title}
        </Link>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground" title={meta}>
          {meta}
        </span>
      </td>

      <td data-label="Dates" className="px-4 py-3 tabular-nums">
        <span className="block whitespace-nowrap">{formatDateRange(a.startDate, a.endDate)}</span>
        <span className={`block text-xs ${live ? "font-semibold text-[var(--conflict-text)]" : "text-muted-foreground"}`}>
          {whenLabel(a, today)}
        </span>
      </td>

      <td data-label="Type" className="px-4 py-3 text-[var(--body-muted)]">{KIND_LABEL[o.kind]}</td>

      <td data-label="Collided with" className="px-4 py-3">
        {o.collisions.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {o.collisions.map((c, i) => (
              <CollisionLine key={c.other?.id ?? i} c={c} kind={o.kind} past={state === "past"} />
            ))}
          </ul>
        ) : (
          <span className="text-[var(--body-muted)]">{o.details}</span>
        )}
        {o.people.length > 0 && (
          <span className="mt-1 block text-xs text-muted-foreground">People: {o.people.join(", ")}</span>
        )}
      </td>

      <td data-label="Accepted" className="px-4 py-3">
        <span className="block whitespace-nowrap tabular-nums">{formatDate(o.acceptedAt)}</span>
        <span className="block truncate text-xs text-muted-foreground" title={o.acceptedBy ?? undefined}>
          {o.acceptedBy ?? "no user recorded"}
        </span>
      </td>
    </tr>
  );
}

const STATE_TEXT: Record<Collision["state"], string> = {
  live: "overlaps",
  moved: "moved away",
  "venue-changed": "other venue now",
  dropped: "dropped",
  missing: "deleted",
};

/**
 * One activity this booking collided with. Red only when it still matters:
 * on a past row the overlap is history, so it is drawn in grey.
 */
function CollisionLine({ c, kind, past }: { c: Collision; kind: Kind; past: boolean }) {
  const other = c.other;
  const tone =
    c.state === "live" && !past
      ? { dot: "bg-[var(--conflict)]", text: "text-[var(--conflict-text)]" }
      : c.state === "live"
        ? { dot: "bg-[var(--faint-foreground)]", text: "text-muted-foreground" }
        : { dot: "bg-[var(--status-conducted-solid)]", text: "text-[var(--status-conducted)]" };
  const stateText = c.state === "live" && past ? "overlapped" : STATE_TEXT[c.state];
  const sub = [
    other ? formatDateRange(other.startDate, other.endDate) : null,
    other && kind === "VENUE" ? other.venueName : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li className="flex items-start gap-2">
      <span aria-hidden="true" className={`mt-[7px] size-1.5 shrink-0 rounded-full ${tone.dot}`} />
      <span className="min-w-0">
        {other ? (
          <Link href={`/activities/${other.id}`} className="block truncate hover:text-primary" title={other.title}>
            {other.title}
          </Link>
        ) : (
          <span className="block text-muted-foreground">A deleted activity</span>
        )}
        <span className="block text-xs text-muted-foreground tabular-nums">
          {sub}
          {sub && " · "}
          <span className={`font-semibold ${tone.text}`}>{stateText}</span>
        </span>
      </span>
    </li>
  );
}
