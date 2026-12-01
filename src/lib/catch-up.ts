/**
 * Catch-up plan arithmetic.
 *
 * A postponement is only half a fact. "Moved to 21 October" says nothing about
 * whether that is a week's slip or a quarter's, and a plan made of new dates
 * alone cannot be read as a history. What follows turns the RescheduleRecord
 * rows into what a reader actually wants: where the activity was first
 * booked, every move after that with its reason, and how far it has travelled.
 */

const MS_PER_DAY = 86_400_000;

export interface Slot {
  start: Date;
  end: Date;
}

export interface Move {
  id: string;
  /** The slot this move vacated. */
  from: Slot;
  /** The slot it moved to. */
  to: Slot;
  reason: string;
  recordedAt: Date;
  /** Days the start moved by. Negative when it was brought forward. */
  shiftDays: number;
}

export interface CatchUpRow {
  id: string;
  title: string;
  divisionAcronym: string | null;
  venueName: string | null;
  /** Where it was booked before the first postponement. */
  original: Slot;
  /** Where it sits now. */
  current: Slot;
  /** Every postponement, in the order it was recorded. */
  moves: Move[];
  /** Days between the original start and the current one. Never negative. */
  slipDays: number;
}

interface ActivityLike {
  id: string;
  title: string;
  startDate: Date;
  endDate: Date;
  leadDivision: { acronym: string | null } | null;
  venue: { name: string } | null;
  reschedules: {
    id: string;
    previousStartDate: Date;
    previousEndDate: Date;
    proposedStartDate: Date;
    proposedEndDate: Date;
    reasonForPostponement: string;
    createdAt: Date;
  }[];
}

export function days(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / MS_PER_DAY);
}

export function toCatchUpRow(a: ActivityLike): CatchUpRow {
  // Recording order is the history. Sorting by date instead would scramble an
  // activity that was pushed out and later pulled back in.
  const ordered = [...a.reschedules].sort(
    (x, y) => x.createdAt.getTime() - y.createdAt.getTime(),
  );

  const current = { start: a.startDate, end: a.endDate };
  const moves: Move[] = ordered.map((r) => ({
    id: r.id,
    from: { start: r.previousStartDate, end: r.previousEndDate },
    to: { start: r.proposedStartDate, end: r.proposedEndDate },
    reason: r.reasonForPostponement,
    recordedAt: r.createdAt,
    shiftDays: days(r.previousStartDate, r.proposedStartDate),
  }));

  const original = moves[0]?.from ?? current;

  return {
    id: a.id,
    title: a.title,
    divisionAcronym: a.leadDivision?.acronym ?? null,
    venueName: a.venue?.name ?? null,
    original,
    current,
    moves,
    slipDays: Math.max(0, days(original.start, current.start)),
  };
}

export interface CatchUpSummary {
  activities: number;
  postponements: number;
  /** Mean slip in whole days, or null when there is nothing to average. */
  averageSlip: number | null;
}

export function summarise(rows: CatchUpRow[]): CatchUpSummary {
  return {
    activities: rows.length,
    postponements: rows.reduce((n, r) => n + r.moves.length, 0),
    averageSlip: rows.length
      ? Math.round(rows.reduce((n, r) => n + r.slipDays, 0) / rows.length)
      : null,
  };
}
