import "server-only";

import { cookies } from "next/headers";

import { prisma } from "@/lib/db";
import { listAwaitingStatus } from "@/lib/queries";

/**
 * Notifications come in two kinds, and neither has a table of its own.
 *
 * "New activity booked": an activity someone else booked recently. What a user
 * has already seen is a timestamp in a cookie, one per user, so marking them
 * read needs no database change. The trade-off: read state is per browser.
 *
 * "Needs a status update": an activity whose last day has passed while it still
 * says Planned, shown only to the account that booked it. That is a task, not
 * news, so it has no read state — it stays until the status is changed, and
 * then stops existing on its own.
 */

const WINDOW_DAYS = 30;
const LIMIT = 15;
/** With no cookie yet, only the last week counts as new, not a month of backlog. */
const FIRST_VISIT_DAYS = 7;

export function seenCookieName(userId: string): string {
  return `coa_seen_${userId}`;
}

export interface BookingNotification {
  id: string;
  title: string;
  startDate: Date;
  endDate: Date;
  createdAt: Date;
  by: string | null;
  unread: boolean;
}

export async function getBookingNotifications(userId: string): Promise<{
  items: BookingNotification[];
  unread: number;
}> {
  const store = await cookies();
  const raw = store.get(seenCookieName(userId))?.value;
  const parsed = raw ? new Date(raw) : null;
  const seenAt =
    parsed && !Number.isNaN(parsed.getTime())
      ? parsed
      : new Date(Date.now() - FIRST_VISIT_DAYS * 86_400_000);

  const rows = await prisma.activity.findMany({
    where: {
      archivedAt: null,
      createdAt: { gte: new Date(Date.now() - WINDOW_DAYS * 86_400_000) },
      // Your own bookings are not news to you. Spelled out with OR because
      // a plain NOT would also drop rows whose booker is unknown (NULL).
      OR: [{ createdById: null }, { createdById: { not: userId } }],
    },
    select: {
      id: true,
      title: true,
      startDate: true,
      endDate: true,
      createdAt: true,
      createdBy: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
    take: LIMIT,
  });

  const items = rows.map((r) => ({
    id: r.id,
    title: r.title,
    startDate: r.startDate,
    endDate: r.endDate,
    createdAt: r.createdAt,
    by: r.createdBy?.name ?? r.createdBy?.email ?? null,
    unread: r.createdAt > seenAt,
  }));

  return { items, unread: items.filter((i) => i.unread).length };
}

export interface StatusReminder {
  id: string;
  title: string;
  startDate: Date;
  endDate: Date;
  /** Whole days since the activity's last day; 1 means it ended yesterday. */
  daysAgo: number;
}

/**
 * Activities that ended before `today` and are still Planned, oldest first,
 * limited to the ones `userId` booked — the booker is the one asked to report
 * how it went. `total` is the real count; `items` is capped so the panel
 * stays short.
 */
export async function getStatusReminders(
  today: Date,
  userId: string,
): Promise<{
  items: StatusReminder[];
  total: number;
}> {
  const rows = await listAwaitingStatus(today, userId);
  const items = rows.slice(0, LIMIT).map((r) => ({
    id: r.id,
    title: r.title,
    startDate: r.startDate,
    endDate: r.endDate,
    daysAgo: Math.round((today.getTime() - r.endDate.getTime()) / 86_400_000),
  }));
  return { items, total: rows.length };
}
