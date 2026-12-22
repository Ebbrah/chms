import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyRoles } from "@/lib/auth/session";
import { canFinance } from "@/lib/auth/permissions";
import { Button } from "@/components/ui/button";
import {
  UnregisteredSeedsTable,
  type UnregisteredSeedRow,
} from "./unregistered-seeds-table";

type MemberSeedRow = UnregisteredSeedRow & { updated_at: string };

type MemberOfferingRow = {
  offering_number: string | null;
  user_id: string | null;
};

const PAGE_SIZE = 1000;

/** PostgREST returns at most 1,000 rows unless the query is paged. */
async function fetchAll<T>(
  run: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await run(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return all;
}

export default async function UnregisteredSeedsPage() {
  const roles = await getMyRoles();
  if (!canFinance(roles)) redirect("/dashboard/members");

  const supabase = await createClient();

  const seeds = await fetchAll<MemberSeedRow>((from, to) =>
    supabase
      .from("member_seeds")
      .select(
        "id,offering_number,full_name,gender,phone,pledge_ahadi,pledge_jengo,pledge_dayosisi,updated_at",
      )
      .order("updated_at", { ascending: false })
      .range(from, to),
  );

  const members = await fetchAll<MemberOfferingRow>((from, to) =>
    supabase
      .from("members")
      .select("offering_number, user_id")
      .not("user_id", "is", null)
      .not("offering_number", "is", null)
      .order("id", { ascending: true })
      .range(from, to),
  );

  const registeredOfferingNumbers = new Set(
    members.map((m) => String(m.offering_number ?? "").trim()).filter(Boolean),
  );

  const unregisteredSeeds = seeds.filter(
    (seed) => !registeredOfferingNumbers.has(String(seed.offering_number ?? "").trim()),
  );
  const sortedUnregisteredSeeds = [...unregisteredSeeds].sort((a, b) =>
    String(a.offering_number ?? "").localeCompare(String(b.offering_number ?? ""), undefined, {
      numeric: true,
      sensitivity: "base",
    }),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Uploaded but not registered</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/dashboard/members">Back to members</Link>
          </Button>
        </div>
      </div>
      <UnregisteredSeedsTable
        unmatchedRows={sortedUnregisteredSeeds}
        allRows={seeds}
      />
    </div>
  );
}
