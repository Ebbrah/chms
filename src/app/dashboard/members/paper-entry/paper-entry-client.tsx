"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { lookupPaperMemberSeed, type PaperMemberSeedView } from "@/lib/actions/members";
import { MemberEditForm } from "@/app/dashboard/members/[id]/member-edit-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Household = { id: string; name?: string | null };
type ElderOpt = { id: string; full_name?: string | null };
type ChairOpt = { householdId: string; userId: string; fullName: string; jumuiyaLabel: string };

function seedToMember(seed: PaperMemberSeedView | null) {
  if (!seed) {
    return {
      offering_number: "",
      phone: "",
      email: "",
      household_id: "",
      join_date: "",
      address: "",
      notes: "",
      pastoral_notes: "",
      member_details: {},
    };
  }
  return {
    offering_number: seed.offeringNumber,
    phone: seed.phone,
    email: seed.email,
    household_id: seed.householdId,
    join_date: seed.joinDate,
    address: seed.address,
    notes: seed.notes,
    pastoral_notes: seed.pastoralNotes,
    member_details: seed.memberDetails,
  };
}

export function PaperEntryClient({
  households,
  churchElderOptions,
  jumuiyaChairOptions,
  initialSeed = null,
}: {
  households: Household[];
  churchElderOptions: ElderOpt[];
  jumuiyaChairOptions: ChairOpt[];
  initialSeed?: PaperMemberSeedView | null;
}) {
  const router = useRouter();
  const [offeringNumber, setOfferingNumber] = useState(initialSeed?.offeringNumber ?? "");
  const [phone, setPhone] = useState(initialSeed?.phone ?? "");
  const [lookupMsg, setLookupMsg] = useState<string | null>(
    initialSeed ? `Loaded ${initialSeed.fullName}. Update the form and save.` : null,
  );
  const [lookingUp, setLookingUp] = useState(false);
  const [formKey, setFormKey] = useState(initialSeed?.seedId || "blank");
  const [seed, setSeed] = useState<PaperMemberSeedView | null>(initialSeed);
  const [prefill, setPrefill] = useState<{ offeringNumber: string; phone: string }>({
    offeringNumber: "",
    phone: "",
  });

  async function onLookup(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLookingUp(true);
    setLookupMsg(null);
    try {
      const fd = new FormData();
      fd.set("offering_number", offeringNumber.trim());
      fd.set("phone", phone.trim());
      const res = await lookupPaperMemberSeed(fd);
      if (!("ok" in res)) {
        setLookupMsg(res.error);
        return;
      }
      if (res.seed) {
        setSeed(res.seed);
        setPrefill({
          offeringNumber: res.seed.offeringNumber,
          phone: res.seed.phone,
        });
        setFormKey(res.seed.seedId);
        setLookupMsg(`Loaded ${res.seed.fullName}. Update the form and save.`);
      } else {
        setSeed(null);
        setPrefill({ offeringNumber: offeringNumber.trim(), phone: phone.trim() });
        setFormKey(`new-${offeringNumber.trim()}-${phone.trim()}-${Date.now()}`);
        setLookupMsg("No uploaded row found. Fill the form to add this member.");
      }
    } finally {
      setLookingUp(false);
    }
  }

  function onBlank() {
    setSeed(null);
    setOfferingNumber("");
    setPhone("");
    setPrefill({ offeringNumber: "", phone: "" });
    setFormKey(`blank-${Date.now()}`);
    setLookupMsg("New member form.");
    router.replace("/dashboard/members/paper-entry");
  }

  function onPaperSaved() {
    setSeed(null);
    setOfferingNumber("");
    setPhone("");
    setPrefill({ offeringNumber: "", phone: "" });
    setFormKey(`blank-${Date.now()}`);
    setLookupMsg(null);
    router.replace("/dashboard/members/paper-entry");
  }

  const member = seedToMember(
    seed
      ? seed
      : prefill.offeringNumber || prefill.phone
        ? {
            seedId: "",
            fullName: "",
            email: "",
            offeringNumber: prefill.offeringNumber,
            phone: prefill.phone,
            householdId: "",
            joinDate: "",
            address: "",
            notes: "",
            pastoralNotes: "",
            memberDetails: {},
          }
        : null,
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Look up uploaded member</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onLookup(e)} className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="lookup-offering">Offering number</Label>
              <Input
                id="lookup-offering"
                value={offeringNumber}
                onChange={(e) => setOfferingNumber(e.target.value)}
                placeholder="From the Excel list"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lookup-phone">Phone</Label>
              <Input
                id="lookup-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="If they have no offering number"
              />
            </div>
            {lookupMsg ? (
              <p className="text-sm text-muted-foreground sm:col-span-2">{lookupMsg}</p>
            ) : null}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button type="submit" disabled={lookingUp}>
                {lookingUp ? "Looking up…" : "Load existing"}
              </Button>
              <Button type="button" variant="outline" onClick={onBlank}>
                New member
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <MemberEditForm
        key={formKey}
        userId=""
        seedId={seed?.seedId ?? ""}
        fullName={seed?.fullName ?? ""}
        email={member.email}
        member={member}
        households={households}
        churchElderOptions={churchElderOptions}
        jumuiyaChairOptions={jumuiyaChairOptions}
        allowEditDisplayName
        mode="paper"
        onPaperSaved={onPaperSaved}
      />
    </div>
  );
}
