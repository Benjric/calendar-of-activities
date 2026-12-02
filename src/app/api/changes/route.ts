import { auth } from "@/auth";
import { prisma } from "@/lib/db";

/**
 * A fingerprint of the calendar, for open pages to poll.
 *
 * Every booking, edit, reschedule, drop and restore touches an activity's
 * `updatedAt` (and a booking adds a row), so the row count plus the latest
 * `updatedAt` changes whenever anything anyone else would see has changed.
 * One aggregate query, no activity data — the page refreshes itself through
 * its normal, permission-checked render when this moves.
 */
export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return Response.json({ error: "Not signed in" }, { status: 401 });
  }

  const agg = await prisma.activity.aggregate({
    _count: { _all: true },
    _max: { updatedAt: true },
  });

  return Response.json(
    { v: `${agg._count._all}:${agg._max.updatedAt?.getTime() ?? 0}` },
    { headers: { "Cache-Control": "no-store" } },
  );
}
