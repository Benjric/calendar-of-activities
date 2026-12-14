import { VenueManager, type VenueRow } from "@/components/venue-manager";
import { requireAdminPage } from "@/lib/authz";
import { listVenuesWithUsage } from "@/lib/queries";

export const dynamic = "force-dynamic";

/**
 * Venues — Administrator only.
 *
 * A venue added here shows up as a suggestion in the booking form straight
 * away. Venues typed into a booking are added to this list automatically too.
 */
export default async function VenuesPage() {
  await requireAdminPage();

  const venues = await listVenuesWithUsage();
  const rows: VenueRow[] = venues.map((v) => ({
    id: v.id,
    name: v.name,
    location: v.location,
    capacity: v.capacity,
    isBookable: v.isBookable,
    activityCount: v._count.activities,
  }));

  return <VenueManager venues={rows} />;
}
