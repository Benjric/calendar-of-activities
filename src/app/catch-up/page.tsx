import Link from "next/link";

import { summarise, toCatchUpRow, type CatchUpRow, type Slot } from "@/lib/catch-up";
import { formatDate, formatDateRange } from "@/lib/format";
import { requireUser } from "@/lib/authz";
import { listCatchUpPlan } from "@/lib/queries";

export const dynamic = "force-dynamic";

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "+35 days", "3 days earlier", "same day". */
function shiftLabel(d: number): string {
  if (d === 0) return "same start";
  if (d > 0) return `+${plural(d, "day", "days")}`;
  return `${plural(-d, "day", "days")} earlier`;
}

/**
 * The catch-up plan is not a separate document — it is the accumulated
 * RescheduleRecord rows. An activity can slip more than once, and each slip
 * keeps its own reason, which is why these are rows rather than two columns.
 *
 * One card per activity: who and how far on the left, and the path it took on
 * the right, read top to bottom from where it was first booked to where it
 * sits now. Every reason is visible without opening anything.
 */
export default async function CatchUpPage() {
  await requireUser();
  const activities = await listCatchUpPlan();

  const rows = activities.map(toCatchUpRow);
  const summary = summarise(rows);

  const stats = [
    {
      value: String(summary.activities),
      label: summary.activities === 1 ? "activity postponed" : "activities postponed",
    },
    {
      value: String(summary.postponements),
      label: summary.postponements === 1 ? "postponement in all" : "postponements in all",
    },
    {
      value: summary.averageSlip === null ? "—" : plural(summary.averageSlip, "day", "days"),
      label: "average slip",
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-6">
      <div className="anim-up flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="flex max-w-[560px] flex-col gap-2">
          <h1 className="text-[32px] leading-tight sm:text-[38px]">Catch-up Plan</h1>
          <p className="text-base leading-relaxed text-[var(--body-muted)]">
            Every postponed activity: where it was first booked, each move and
            its reason, and where it sits now.
          </p>
        </div>

        {rows.length > 0 && (
          <dl className="surface flex divide-x divide-border">
            {stats.map((s) => (
              <div key={s.label} className="flex flex-col px-5 py-3">
                <dt className="order-2 text-[13px] text-muted-foreground">{s.label}</dt>
                <dd className="figure order-1 text-[22px] leading-tight font-semibold">
                  {s.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="anim-up flex flex-col items-center gap-1.5 rounded-2xl border border-dashed border-[var(--input)] bg-card px-6 py-12 text-center">
          <strong className="text-base">Nothing postponed</strong>
          <span className="text-[15px] text-muted-foreground">
            Rescheduling an activity adds it here automatically.
          </span>
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-4">
            {rows.map((r, i) => (
              <li
                key={r.id}
                className="anim-up"
                style={{ animationDelay: `${(0.05 + i * 0.05).toFixed(2)}s` }}
              >
                <ActivityCard row={r} />
              </li>
            ))}
          </ul>

          <p className="text-sm text-muted-foreground">
            Each new schedule was re-run through the date conflict check when it was entered.
          </p>
        </>
      )}
    </div>
  );
}

function ActivityCard({ row: r }: { row: CatchUpRow }) {
  const meta = [r.divisionAcronym, r.venueName].filter(Boolean).join(" · ");

  return (
    <article className="surface grid gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,280px)_minmax(0,1fr)] md:gap-10">
      {/* Who, and how far it has moved overall. */}
      <header className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg leading-snug font-bold">
            <Link href={`/activities/${r.id}`} className="hover:text-primary">
              {r.title}
            </Link>
          </h2>
          {meta && <p className="text-sm text-muted-foreground">{meta}</p>}
        </div>

        <div className="flex flex-col gap-1 rounded-xl bg-[var(--status-rescheduled-wash)] px-4 py-3">
          <span className="figure text-[28px] leading-none font-semibold text-[var(--status-rescheduled)]">
            {plural(r.slipDays, "day", "days")}
          </span>
          <span className="text-sm text-[var(--body-muted)]">
            later than first booked · moved {plural(r.moves.length, "time", "times")}
          </span>
        </div>

        <Link
          href={`/activities/${r.id}`}
          className="self-start text-sm font-semibold text-primary hover:text-[var(--primary-hover)]"
        >
          Open activity →
        </Link>
      </header>

      {/* The path it took, first booking to now. */}
      <ol aria-label={`Schedule history of ${r.title}`} className="flex flex-col">
        <Step
          label="First booked"
          slot={r.original}
          state="vacated"
          last={r.moves.length === 0}
        />
        {r.moves.map((m, i) => {
          const isLast = i === r.moves.length - 1;
          return (
            <Step
              key={m.id}
              label={isLast ? "Now" : i === 0 ? "Moved" : "Moved again"}
              /* The activity may have been edited since its last move, so the
                 final step shows where it actually is. */
              slot={isLast ? r.current : m.to}
              state={isLast ? "current" : "vacated"}
              shift={m.shiftDays}
              reason={m.reason}
              recordedAt={m.recordedAt}
              last={isLast}
            />
          );
        })}
      </ol>
    </article>
  );
}

function Step({
  label,
  slot,
  state,
  shift,
  reason,
  recordedAt,
  last,
}: {
  label: string;
  slot: Slot;
  state: "vacated" | "current";
  shift?: number;
  reason?: string;
  recordedAt?: Date;
  last: boolean;
}) {
  const isNow = state === "current";

  return (
    <li className={`relative grid grid-cols-[20px_minmax(0,1fr)] gap-x-3 ${last ? "" : "pb-5"}`}>
      {/* Rail and marker. */}
      <span aria-hidden="true" className="relative flex justify-center">
        {!last && (
          <span className="absolute top-5 -bottom-0 w-0.5 bg-[var(--status-rescheduled-bg)]" />
        )}
        <span
          className={`relative mt-1 size-3.5 rounded-full ${
            isNow
              ? "bg-[var(--status-rescheduled-solid)] ring-4 ring-[var(--status-rescheduled-bg)]"
              : "border-2 border-dashed border-[var(--status-rescheduled-border)] bg-card"
          }`}
        />
      </span>

      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span
            className={`text-xs font-bold tracking-[0.06em] uppercase ${
              isNow ? "text-[var(--status-rescheduled)]" : "text-muted-foreground"
            }`}
          >
            {label}
          </span>
          <span
            className={`tabular-nums ${
              isNow ? "text-base font-semibold" : "text-[15px] text-[var(--body-muted)]"
            }`}
          >
            {formatDateRange(slot.start, slot.end)}
          </span>
          {shift !== undefined && (
            <span className="rounded-md bg-[var(--status-rescheduled-bg)] px-1.5 py-0.5 text-xs font-semibold text-[var(--status-rescheduled)] tabular-nums">
              {shiftLabel(shift)}
            </span>
          )}
        </div>

        {reason && (
          <p className="text-sm leading-snug text-[var(--body-muted)]">“{reason}”</p>
        )}
        {recordedAt && (
          <p className="text-xs text-muted-foreground tabular-nums">
            Recorded {formatDate(recordedAt)}
          </p>
        )}
      </div>
    </li>
  );
}
