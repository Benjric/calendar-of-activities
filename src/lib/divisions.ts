import "server-only";

import { prisma } from "@/lib/db";

/**
 * Lead divisions are typed, with the known ones offered as suggestions.
 *
 * Same idea as venues and programs: a division the list does not have yet is
 * created the first time it leads an activity, and suggested from then on.
 * Divisions also carry an acronym, and people type "HRD" as often as the full
 * name, so a lookup matches either one before anything new is created.
 */

/** Collapses internal whitespace and trims, so spacing never makes a duplicate. */
export function normaliseDivisionName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/**
 * Case-insensitive match on the full name, then on the acronym. Name first, so
 * a division literally called "Finance" wins over one abbreviated "FINANCE".
 */
export async function findDivisionByName(name: string) {
  const clean = normaliseDivisionName(name);
  if (!clean) return null;

  return (
    (await prisma.division.findFirst({
      where: { name: { equals: clean, mode: "insensitive" } },
    })) ??
    (await prisma.division.findFirst({
      where: { acronym: { equals: clean, mode: "insensitive" } },
    }))
  );
}

/**
 * Returns the division with this name or acronym, creating it if it is new.
 * A division that had been switched off is turned back on, since someone has
 * just chosen it to lead an activity.
 */
export async function resolveOrCreateDivision(
  name: string,
): Promise<{ id: string; name: string; created: boolean } | null> {
  const clean = normaliseDivisionName(name);
  if (!clean) return null;

  const existing = await findDivisionByName(clean);
  if (existing) {
    if (!existing.isActive) {
      await prisma.division.update({
        where: { id: existing.id },
        data: { isActive: true },
      });
    }
    return { id: existing.id, name: existing.name, created: false };
  }

  try {
    const created = await prisma.division.create({ data: { name: clean } });
    return { id: created.id, name: created.name, created: true };
  } catch {
    // Another request created the same division between the lookup and the
    // insert. The unique constraint did its job; take whichever row won.
    const raced = await findDivisionByName(clean);
    return raced ? { id: raced.id, name: raced.name, created: false } : null;
  }
}
