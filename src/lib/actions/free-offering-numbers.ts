"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/auth/permissions";
import { getMyRoles } from "@/lib/auth/session";
import { isSingleParishDeployment } from "@/lib/deployment";
import {
  MAX_FREE_OFFERING_NUMBER_UPLOAD,
  offeringNumberDigits,
  parseFreeOfferingNumber,
} from "@/lib/members/free-offering-numbers";

export type FreeOfferingNumberInput = {
  offering_number: string;
};

export type FreeOfferingNumberRow = {
  id: string;
  offering_number: string;
  number_value: number;
  created_at: string;
};

async function orgContext() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, orgId: null as string | null };
  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", user.id)
    .single();
  return { supabase, user, orgId: profile?.org_id ?? null };
}

async function assertAdminPoolAccess() {
  if (!isSingleParishDeployment()) {
    return { error: "Free offering numbers are only managed on the single-parish app." };
  }
  const roles = await getMyRoles();
  if (!isAdmin(roles)) return { error: "Unauthorized" };
  const { supabase, orgId } = await orgContext();
  if (!orgId) return { error: "Unauthorized" };
  return { supabase, orgId };
}

function usedDigitSet(rows: Array<{ offering_number?: string | null }>) {
  const used = new Set<string>();
  for (const row of rows) {
    const digits = offeringNumberDigits(row.offering_number);
    if (digits) used.add(digits);
  }
  return used;
}

export async function loadAvailableFreeOfferingNumbers() {
  const access = await assertAdminPoolAccess();
  if ("error" in access) return { error: access.error };

  const { supabase, orgId } = access;
  const { data, error } = await supabase
    .from("free_offering_numbers")
    .select("id, offering_number, number_value, created_at")
    .eq("org_id", orgId)
    .is("consumed_at", null)
    .order("number_value", { ascending: true });

  if (error) return { error: error.message };
  return {
    ok: true as const,
    rows: (data ?? []) as FreeOfferingNumberRow[],
  };
}

export async function upsertFreeOfferingNumbers(
  inputs: FreeOfferingNumberInput[],
  options?: { replaceAvailable?: boolean },
) {
  const access = await assertAdminPoolAccess();
  if ("error" in access) return { error: access.error };

  const { supabase, orgId } = access;
  const parsed: Array<{ offering_number: string; number_value: number; digits: string }> = [];
  const seenDigits = new Set<string>();
  let duplicateInFile = 0;
  let invalidCount = 0;

  for (const input of inputs ?? []) {
    const parsedNumber = parseFreeOfferingNumber(input.offering_number);
    if (!parsedNumber) {
      invalidCount += 1;
      continue;
    }
    const digits = String(parsedNumber.numberValue);
    if (seenDigits.has(digits)) {
      duplicateInFile += 1;
      continue;
    }
    seenDigits.add(digits);
    parsed.push({
      offering_number: parsedNumber.offeringNumber,
      number_value: parsedNumber.numberValue,
      digits,
    });
  }

  if (parsed.length > MAX_FREE_OFFERING_NUMBER_UPLOAD) {
    return { error: `A single upload can include at most ${MAX_FREE_OFFERING_NUMBER_UPLOAD} numbers.` };
  }

  const [{ data: members }, { data: seeds }, { data: existing }] = await Promise.all([
    supabase.from("members").select("offering_number").eq("org_id", orgId).not("offering_number", "is", null),
    supabase.from("member_seeds").select("offering_number").eq("org_id", orgId),
    supabase.from("free_offering_numbers").select("id, number_value, consumed_at").eq("org_id", orgId),
  ]);

  const used = usedDigitSet([...(members ?? []), ...(seeds ?? [])]);
  const existingByValue = new Map(
    (existing ?? []).map((row) => [Number(row.number_value), row as { id: string; number_value: number; consumed_at: string | null }]),
  );

  if (options?.replaceAvailable) {
    const { error: deleteError } = await supabase
      .from("free_offering_numbers")
      .delete()
      .eq("org_id", orgId)
      .is("consumed_at", null);
    if (deleteError) return { error: deleteError.message };
  }

  const toInsert: Array<{ org_id: string; offering_number: string; number_value: number }> = [];
  const toReactivate: string[] = [];
  let skippedInUse = 0;
  let alreadyQueued = 0;

  for (const row of parsed) {
    if (used.has(row.digits)) {
      skippedInUse += 1;
      continue;
    }
    const current = existingByValue.get(row.number_value);
    if (current && !options?.replaceAvailable) {
      if (current.consumed_at) {
        toReactivate.push(current.id);
      } else {
        alreadyQueued += 1;
      }
      continue;
    }
    if (current?.consumed_at) {
      toReactivate.push(current.id);
      continue;
    }
    toInsert.push({
      org_id: orgId,
      offering_number: row.offering_number,
      number_value: row.number_value,
    });
  }

  const chunkSize = 500;
  for (let i = 0; i < toInsert.length; i += chunkSize) {
    const { error } = await supabase.from("free_offering_numbers").insert(toInsert.slice(i, i + chunkSize));
    if (error) return { error: error.message };
  }

  for (let i = 0; i < toReactivate.length; i += chunkSize) {
    const ids = toReactivate.slice(i, i + chunkSize);
    const { error } = await supabase
      .from("free_offering_numbers")
      .update({ consumed_at: null, consumed_member_id: null, updated_at: new Date().toISOString() })
      .eq("org_id", orgId)
      .in("id", ids);
    if (error) return { error: error.message };
  }

  const added = toInsert.length + toReactivate.length;
  if (!added && !alreadyQueued) {
    return {
      error: skippedInUse
        ? "Every number in the file is already assigned to a member or seed row."
        : "No valid offering numbers found in the file.",
    };
  }

  revalidatePath("/dashboard/members/free-offering-numbers");
  revalidatePath("/dashboard/members/pending-registrations");
  return {
    ok: true as const,
    added,
    skippedInUse,
    alreadyQueued,
    duplicateInFile,
    invalidCount,
  };
}

export async function removeFreeOfferingNumber(id: string) {
  const access = await assertAdminPoolAccess();
  if ("error" in access) return { error: access.error };
  const rowId = String(id ?? "").trim();
  if (!rowId) return { error: "Missing id" };

  const { supabase, orgId } = access;
  const { error } = await supabase
    .from("free_offering_numbers")
    .delete()
    .eq("org_id", orgId)
    .eq("id", rowId)
    .is("consumed_at", null);
  if (error) return { error: error.message };

  revalidatePath("/dashboard/members/free-offering-numbers");
  return { ok: true as const };
}
