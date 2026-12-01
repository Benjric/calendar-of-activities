/**
 * Re-reading accepted conflicts against today's calendar.
 *
 * A ConflictOverride is a snapshot: "when this was booked, it collided with
 * X". Calendars move. X may since have been rescheduled away, dropped, or moved
 * to another hall — and an override that no longer collides is history, not a
 * problem. Re-checking each recorded collision against the current rows is
 * what lets the Conflicts page put the ones that still need a decision first.
 *
 * Pure functions only, so the rules can be checked without a database.
 */

import type { ActivityStatus, ConflictKind } from "@/generated/prisma/enums";

export interface ActivitySnapshot {
  id: string;
  title: string;
  startDate: Date;
  endDate: Date;
  status: ActivityStatus;
  archivedAt: Date | null;
  venueId: string | null;
  venueName: string | null;
}

/** Why a recorded collision is, or is no longer, a collision. */
export type CollisionState =
  | "live" // still overlaps (and, for a venue conflict, still the same hall)
  | "moved" // the dates no longer overlap
  | "venue-changed" // venue conflict: one of the two is in a different hall now
  | "dropped" // the other activity was cancelled
  | "missing"; // the other activity no longer exists

export interface Collision {
  /** The other activity, as it is now. Null when it has been deleted. */
  other: ActivitySnapshot | null;
  state: CollisionState;
}

export interface ReviewedOverride {
  id: string;
  kind: ConflictKind;
  acceptedAt: Date;
  acceptedBy: string | null;
  /** The snapshot text, used when no activity ids were recorded. */
  details: string;
  /** People named in a participant conflict, parsed from the snapshot. */
  people: string[];
  collisions: Collision[];
  live: boolean;
}

export type Bucket = "live" | "resolved" | "past";

export interface ReviewedActivity {
  activity: ActivitySnapshot & {
    divisionLabel: string | null;
  };
  overrides: ReviewedOverride[];
  kinds: ConflictKind[];
  bucket: Bucket;
  liveCount: number;
}

export function overlaps(
  a: { startDate: Date; endDate: Date },
  b: { startDate: Date; endDate: Date },
): boolean {
  return a.startDate <= b.endDate && a.endDate >= b.startDate;
}

export function collisionState(
  kind: ConflictKind,
  self: ActivitySnapshot,
  other: ActivitySnapshot | null,
): CollisionState {
  if (!other) return "missing";
  if (other.archivedAt !== null || other.status === "DROPPED") return "dropped";
  if (!overlaps(self, other)) return "moved";
  if (kind === "VENUE" && (!self.venueId || self.venueId !== other.venueId)) {
    return "venue-changed";
  }
  return "live";
}

/** summariseConflict in actions.ts appends " — affecting A, B" for people. */
export function parsePeople(details: string): string[] {
  const at = details.indexOf(" — affecting ");
  if (at === -1) return [];
  return details
    .slice(at + " — affecting ".length)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

interface OverrideRow {
  id: string;
  kind: ConflictKind;
  details: string;
  conflictingActivityIds: string[];
  overriddenAt: Date;
  overriddenBy: { name: string | null; email: string } | null;
  activity: ActivitySnapshot & {
    leadDivision: { acronym: string | null; name: string } | null;
  };
}

const KIND_ORDER: ConflictKind[] = ["DATE", "VENUE", "PARTICIPANT"];

/**
 * Groups overrides by the activity that accepted them and grades each one.
 *
 * An override with no recorded ids (very old rows) cannot be re-checked, so it
 * counts as live while its activity is still ahead — the cautious reading.
 */
export function reviewConflicts(
  rows: OverrideRow[],
  others: Map<string, ActivitySnapshot>,
  today: Date,
): ReviewedActivity[] {
  const byActivity = new Map<string, OverrideRow[]>();
  for (const r of rows) {
    if (r.activity.archivedAt !== null) continue;
    const list = byActivity.get(r.activity.id) ?? [];
    list.push(r);
    byActivity.set(r.activity.id, list);
  }

  const out: ReviewedActivity[] = [];
  for (const list of byActivity.values()) {
    const a = list[0].activity;

    const overrides: ReviewedOverride[] = list
      .map((o) => {
        const collisions = o.conflictingActivityIds.map((id) => {
          const other = others.get(id) ?? null;
          return { other, state: collisionState(o.kind, a, other) };
        });
        const live =
          collisions.length === 0
            ? a.endDate >= today
            : collisions.some((c) => c.state === "live");
        return {
          id: o.id,
          kind: o.kind,
          acceptedAt: o.overriddenAt,
          acceptedBy: o.overriddenBy?.name ?? o.overriddenBy?.email ?? null,
          details: o.details,
          people: o.kind === "PARTICIPANT" ? parsePeople(o.details) : [],
          collisions,
          live,
        };
      })
      // Live first, then newest decision first.
      .sort(
        (x, y) =>
          Number(y.live) - Number(x.live) ||
          y.acceptedAt.getTime() - x.acceptedAt.getTime(),
      );

    const liveCount = overrides.filter((o) => o.live).length;
    const past = a.endDate < today;

    out.push({
      activity: {
        ...a,
        divisionLabel: a.leadDivision?.acronym ?? a.leadDivision?.name ?? null,
      },
      overrides,
      kinds: KIND_ORDER.filter((k) => overrides.some((o) => o.kind === k)),
      bucket: past ? "past" : liveCount > 0 ? "live" : "resolved",
      liveCount,
    });
  }

  // Live, then resolved, then past. Soonest first while there is still time to
  // act; most recent first once it is over.
  const rank: Record<Bucket, number> = { live: 0, resolved: 1, past: 2 };
  return out.sort(
    (x, y) =>
      rank[x.bucket] - rank[y.bucket] ||
      (x.bucket === "past"
        ? y.activity.startDate.getTime() - x.activity.startDate.getTime()
        : x.activity.startDate.getTime() - y.activity.startDate.getTime()),
  );
}
