import Link from "next/link";

import { StatusBadge } from "@/components/status-badge";
import { requireManagerPage } from "@/lib/authz";
import {
  reviewConflicts,
  type ActivitySnapshot,
  type Collision,
  type ReviewedActivity,
  type ReviewedOverride,
} from "@/lib/conflict-review";
import { prisma } from "@/lib/db";
import { formatDate, formatDateRange } from "@/lib/format";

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
  const q = typeof params.q === "string" ? params.q.trim() : "";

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

  // reviewConflicts already orders activities (soonest first, past newest
  // first); a stable sort by state keeps that order inside each group.
  const allRows: Row[] = reviewed
    .flatMap((r) =>
      r.overrides.map((o) => ({
        activity: r.activity,
        override: o,
        state: (r.bucket === "past" ? "past" : o.live ? "live" : "resolved") as RowState,
      })),
    )
    .sort((x, y) => STATE_RANK[x.state] - STATE_RANK[y.state]);

  // Kind and search narrow the pool; the status tabs count within it.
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

  const count = (s: RowState | "all") => (s === "all" ? pool.length : pool.filter((r) => r.state === s).length);

  const liveActivities = new Set(allRows.filter((r) => r.state === "live").map((r) => r.activity.id));
  const nextClash = allRows.find((r) => r.state === "live")?.activity.startDate;

  /** Builds a link that changes one filter and keeps the others. */
  function href(change: Record<string, string | null>) {
    const next = new URLSearchParams();
    const merged = { show: show === "all" ? null : show, kind: kind?.toLowerCase() ?? null, q: q || null, ...change };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const s = next.toString();
    return s ? `/conflicts?${s}` : "/conflicts";
  }

  const filtered = Boolean(kind || q);

  return (
    <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-5">
      <div className="anim-up flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="flex max-w-[560px] flex-col gap-2">
          <h1 className="text-[32px] leading-tight sm:text-[36px]">Accepted conflicts</h1>
          <p className="text-base leading-relaxed text-[var(--body-muted)]">
            Bookings someone chose to continue past a date, venue or participant
            clash, re-checked against today&apos;s calendar.
          </p>
        </div>

        {allRows.length > 0 && (
          <dl className="surface flex divide-x divide-border">
            <Stat
              value={String(liveActivities.size)}
              label={liveActivities.size === 1 ? "activity still colliding" : "activities still colliding"}
              alert={liveActivities.size > 0}
            />
            <Stat value={nextClash ? formatDate(nextClash) : "—"} label="next clash" />
            <Stat value={String(allRows.length)} label="accepted in all" />
          </dl>
        )}
      </div>

      {allRows.length === 0 ? (
        <EmptyState
          title="No accepted conflicts"
          body="Nothing on the active calendar was booked over a collision."
        />
      ) : (
        <section className="surface anim-up overflow-hidden" style={{ animationDelay: "0.05s" }}>
          {/* Toolbar: status tabs, then search and type. */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <nav aria-label="Filter by status" className="flex flex-wrap gap-1 rounded-xl bg-[var(--subtle)] p-1">
              {STATES.map((s) => {
                const on = show === s.key;
                const n = count(s.key);
                return (
                  <Link
                    key={s.key}
                    href={href({ show: s.key === "all" ? null : s.key })}
                    scroll={false}
                    aria-current={on ? "page" : undefined}
                    className={`press flex min-h-9 items-center gap-1.5 rounded-[9px] px-3 text-sm font-semibold transition-[background-color,color,box-shadow] duration-200 ${
                      on
                        ? "bg-card text-foreground shadow-[0_1px_2px_rgb(15_23_42/0.08)]"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {s.key === "live" && n > 0 && (
                      <span aria-hidden="true" className="size-2 rounded-full bg-[var(--conflict)]" />
                    )}
                    {s.label}
                    <span className="font-bold tabular-nums">{n}</span>
                  </Link>
                );
              })}
            </nav>

            <form action="/conflicts" className="flex flex-wrap items-center gap-2">
              {show !== "all" && <input type="hidden" name="show" value={show} />}
              <label className="sr-only" htmlFor="conflict-q">Search</label>
              <input
                id="conflict-q"
                name="q"
                type="search"
                defaultValue={q}
                placeholder="Search activity or venue"
                className="field-input h-9 w-[220px] rounded-lg px-3 text-sm"
              />
              <label className="sr-only" htmlFor="conflict-kind">Conflict type</label>
              <select
                id="conflict-kind"
                name="kind"
                defaultValue={kind?.toLowerCase() ?? ""}
                className="field-input h-9 rounded-lg px-2.5 text-sm"
              >
                <option value="">All types</option>
                {KINDS.map((k) => (
                  <option key={k} value={k.toLowerCase()}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </select>
              <button type="submit" className="btn-ghost h-9 px-3 text-sm">
                Apply
              </button>
              {filtered && (
                <Link href={href({ kind: null, q: null })} className="text-sm font-semibold text-primary hover:text-[var(--primary-hover)]">
                  Clear
                </Link>
              )}
            </form>
          </div>

          {rows.length === 0 ? (
            <div className="px-6 py-10 text-center text-[15px] text-muted-foreground">
              {show === "live" && !filtered
                ? "Nothing is colliding right now. Every accepted conflict has since been resolved or has passed."
                : "No accepted conflicts match these filters."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] border-collapse text-left text-sm">
                <thead className="bg-[var(--header-bg)]">
                  <tr className="border-b border-border">
                    {["Status", "Activity", "Dates", "Type", "Collides with", "Accepted", ""].map((h) => (
                      <th key={h} scope="col" className="eyebrow px-4 py-2.5 font-bold whitespace-nowrap">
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
            Showing {rows.length} of {allRows.length}. Still colliding means the other activity
            still overlaps today (for venue conflicts, in the same hall).
          </p>
        </section>
      )}
    </div>
  );
}

function Stat({ value, label, alert = false }: { value: string; label: string; alert?: boolean }) {
  return (
    <div className="flex flex-col px-5 py-3">
      <dt className="order-2 text-[13px] text-muted-foreground">{label}</dt>
      <dd className={`figure order-1 text-[22px] leading-tight font-semibold ${alert ? "text-[var(--conflict)]" : ""}`}>
        {value}
      </dd>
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
  const meta = [a.venueName, a.divisionLabel].filter(Boolean).join(" · ");
  const canReschedule = state === "live" && (a.status === "PLANNED" || a.status === "RESCHEDULED");

  return (
    <tr
      className={`border-b border-[var(--meter-track)] align-top transition-colors last:border-b-0 hover:bg-[var(--weekend-bg)] ${
        state === "live" ? "shadow-[inset_3px_0_0_var(--conflict)]" : ""
      }`}
    >
      <td className="px-4 py-3">
        <span className={`inline-flex h-6 items-center rounded-md border px-2 text-xs font-bold whitespace-nowrap ${pill.cls}`}>
          {pill.label}
        </span>
      </td>

      <td className="max-w-[260px] px-4 py-3">
        <div className="flex flex-col gap-1">
          <Link href={`/activities/${a.id}`} className="font-semibold leading-snug hover:text-primary">
            {a.title}
          </Link>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <StatusBadge status={a.status} />
            {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
          </div>
        </div>
      </td>

      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
        <div>{formatDateRange(a.startDate, a.endDate)}</div>
        <div className={`text-xs ${state === "live" ? "font-semibold text-[var(--conflict-text)]" : "text-muted-foreground"}`}>
          {whenLabel(a, today)}
        </div>
      </td>

      <td className="px-4 py-3">
        <span className="inline-flex h-6 items-center rounded-md border border-border bg-card px-2 text-xs font-semibold whitespace-nowrap text-[var(--body-muted)]">
          {KIND_LABEL[o.kind]}
        </span>
      </td>

      <td className="max-w-[340px] px-4 py-3">
        {o.collisions.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {o.collisions.map((c, i) => (
              <CollisionLine key={c.other?.id ?? i} c={c} kind={o.kind} />
            ))}
          </ul>
        ) : (
          <span className="text-[var(--body-muted)]">{o.details}</span>
        )}
        {o.people.length > 0 && (
          <p className="mt-1.5 text-xs text-muted-foreground">
            People: {o.people.join(", ")}
          </p>
        )}
      </td>

      <td className="px-4 py-3 whitespace-nowrap">
        <div className="tabular-nums">{formatDate(o.acceptedAt)}</div>
        <div className="text-xs text-muted-foreground">{o.acceptedBy ?? "no user recorded"}</div>
      </td>

      <td className="px-4 py-3 text-right whitespace-nowrap">
        <div className="flex flex-col items-end gap-1">
          <Link href={`/activities/${a.id}`} className="font-semibold text-primary hover:text-[var(--primary-hover)]">
            Open
          </Link>
          {canReschedule && (
            <Link
              href={`/activities/${a.id}#status-actions`}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              Reschedule
            </Link>
          )}
        </div>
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

function CollisionLine({ c, kind }: { c: Collision; kind: Kind }) {
  const live = c.state === "live";
  const other = c.other;

  return (
    <li className="flex items-start gap-2">
      <span
        aria-hidden="true"
        className={`mt-1.5 size-2 shrink-0 rounded-full ${live ? "bg-[var(--conflict)]" : "bg-[var(--status-conducted-solid)]"}`}
      />
      <span className="min-w-0 leading-snug">
        {other ? (
          <Link href={`/activities/${other.id}`} className={`font-medium hover:text-primary ${live ? "" : "text-[var(--body-muted)]"}`}>
            {other.title}
          </Link>
        ) : (
          <span className="text-muted-foreground">A deleted activity</span>
        )}
        <span className="block text-xs text-muted-foreground tabular-nums">
          {other && formatDateRange(other.startDate, other.endDate)}
          {other && kind === "VENUE" && other.venueName ? ` · ${other.venueName}` : ""}
          {other ? " · " : ""}
          <span className={`font-semibold ${live ? "text-[var(--conflict-text)]" : "text-[var(--status-conducted)]"}`}>
            {STATE_TEXT[c.state]}
          </span>
        </span>
      </span>
    </li>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="anim-up flex flex-col items-center gap-1.5 rounded-2xl border border-dashed border-[var(--input)] bg-card px-6 py-10 text-center">
      <svg viewBox="0 0 24 24" fill="none" stroke="var(--status-conducted-solid)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-8">
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12l3 3 5-6" />
      </svg>
      <strong className="text-base">{title}</strong>
      <span className="text-[15px] text-muted-foreground">{body}</span>
    </div>
  );
}
