import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyRoles } from "@/lib/auth/session";
import { canEnterPaperMembers, canFinance } from "@/lib/auth/permissions";
import { isSingleParishDeployment } from "@/lib/deployment";
import { MemberProfileReport } from "@/components/members/member-profile-report";
import { sanitizeMemberDetailsForDisplay } from "@/lib/members/sanitize-member-details";
import { loadEldersForHousehold } from "@/lib/members/household-leaders";

export const dynamic = "force-dynamic";

export default async function UnregisteredSeedProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const roles = await getMyRoles();
  if (!canFinance(roles) && !canEnterPaperMembers(roles)) redirect("/dashboard");

  const { id } = await params;
  const supabase = await createClient();
  const { data: seed } = await supabase
    .from("member_seeds")
    .select("id, offering_number, full_name, phone, gender, raw")
    .eq("id", id)
    .maybeSingle();
  if (!seed) notFound();

  const details = sanitizeMemberDetailsForDisplay(seed.raw);
  if (!details.gender && seed.gender) details.gender = seed.gender;
  if (!details.full_name && seed.full_name) details.full_name = seed.full_name;

  const householdId = String(details.household_id ?? "").trim();
  const [{ data: household }, elders] = await Promise.all([
    householdId
      ? supabase.from("households").select("name").eq("id", householdId).maybeSingle()
      : Promise.resolve({ data: null }),
    loadEldersForHousehold(supabase, householdId || null),
  ]);

  const email = String(details.email ?? "").trim() || null;
  const canCorrect = isSingleParishDeployment() && canEnterPaperMembers(roles);

  return (
    <MemberProfileReport
      profileId={String(seed.id)}
      canEdit={canCorrect}
      editHref={`/dashboard/members/paper-entry?seed=${seed.id}`}
      backHref="/dashboard/members/unregistered-seeds"
      initialData={{
        profile: {
          id: String(seed.id),
          full_name: String(seed.full_name ?? details.full_name ?? "").trim() || null,
          email,
        },
        member: {
          offering_number: seed.offering_number,
          phone: seed.phone,
          email,
          address: String(details.address ?? "").trim() || null,
          member_details: details,
        },
        household: household ? { name: household.name } : null,
        elders,
      }}
    />
  );
}
