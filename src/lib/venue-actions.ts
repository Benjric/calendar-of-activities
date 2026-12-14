"use server";

import { revalidatePath } from "next/cache";

import { AuthorizationError, requireAdminAction } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { normaliseVenueName } from "@/lib/venues";
import {
  createVenueSchema,
  deleteVenueSchema,
  updateVenueSchema,
} from "@/lib/validation";

/**
 * Venue management is Administrator-only. Re-checked here rather than trusted
 * from the page, since a Server Function is reachable by direct POST.
 */

export interface VenueActionResult {
  ok: boolean;
  errors?: Record<string, string>;
  message?: string;
}

function fieldErrors(error: {
  issues: { path: PropertyKey[]; message: string }[];
}) {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_");
    out[key] ??= issue.message;
  }
  return out;
}

async function guard(
  fn: () => Promise<VenueActionResult>,
): Promise<VenueActionResult> {
  try {
    await requireAdminAction("Only Administrators can manage venues.");
    return await fn();
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, message: e.message };
    throw e;
  }
}

const DUPLICATE = { name: "A venue with that name already exists" };

/** Case-insensitive, like the booking form's lookup, so "hall a" ≠ "Hall A" can't both exist. */
async function nameTaken(name: string, exceptId?: string) {
  const found = await prisma.venue.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  return found !== null;
}

export async function createVenue(raw: unknown): Promise<VenueActionResult> {
  return guard(async () => {
    const parsed = createVenueSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };

    const name = normaliseVenueName(parsed.data.name);
    if (await nameTaken(name)) return { ok: false, errors: DUPLICATE };

    try {
      await prisma.venue.create({
        data: {
          name,
          location: parsed.data.location ?? null,
          capacity: parsed.data.capacity ?? null,
          isBookable: parsed.data.isBookable,
        },
      });
    } catch {
      // Lost a race with another request creating the same name.
      return { ok: false, errors: DUPLICATE };
    }

    revalidatePath("/venues");
    return { ok: true, message: `${name} added.` };
  });
}

export async function updateVenue(raw: unknown): Promise<VenueActionResult> {
  return guard(async () => {
    const parsed = updateVenueSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };

    const { venueId } = parsed.data;
    const name = normaliseVenueName(parsed.data.name);

    const target = await prisma.venue.findUnique({
      where: { id: venueId },
      select: { id: true },
    });
    if (!target) return { ok: false, message: "That venue no longer exists." };
    if (await nameTaken(name, venueId)) return { ok: false, errors: DUPLICATE };

    try {
      await prisma.venue.update({
        where: { id: venueId },
        data: {
          name,
          location: parsed.data.location ?? null,
          capacity: parsed.data.capacity ?? null,
          isBookable: parsed.data.isBookable,
        },
      });
    } catch {
      return { ok: false, errors: DUPLICATE };
    }

    revalidatePath("/venues");
    return { ok: true, message: `${name} updated.` };
  });
}

/**
 * Only a venue nothing was ever booked at can be removed. Activities point at
 * a venue with ON DELETE SET NULL, so deleting a used one would quietly blank
 * the venue on every past booking.
 */
export async function deleteVenue(raw: unknown): Promise<VenueActionResult> {
  return guard(async () => {
    const parsed = deleteVenueSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };

    const { venueId } = parsed.data;
    const venue = await prisma.venue.findUnique({
      where: { id: venueId },
      select: { name: true, _count: { select: { activities: true } } },
    });
    if (!venue) return { ok: false, message: "That venue no longer exists." };

    const used = venue._count.activities;
    if (used > 0) {
      return {
        ok: false,
        message: `${venue.name} is used by ${used} ${used === 1 ? "activity" : "activities"}, so it can't be removed.`,
      };
    }

    await prisma.venue.delete({ where: { id: venueId } });
    revalidatePath("/venues");
    return { ok: true, message: `${venue.name} removed.` };
  });
}
