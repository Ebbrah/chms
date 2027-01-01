"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitPledge2027 } from "@/lib/actions/annual-pledges";
import { PLEDGE_CAMPAIGN_BANNER, type PledgeAmounts } from "@/lib/members/annual-pledges";
import { ActionButton } from "@/components/ui/action-button";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { envelopePledgeLabels } from "@/lib/offering/envelope-pledges";

export const PLEDGE_2027_SUBMITTED_EVENT = "pledge-2027-submitted";

export function Pledge2027Dialog({
  memberId,
  initial,
  submitted,
}: {
  memberId: string;
  initial: PledgeAmounts;
  submitted: boolean;
}) {
  const router = useRouter();
  const pledgeLabels = envelopePledgeLabels();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ahadi, setAhadi] = useState(initial.ahadi);
  const [jengo, setJengo] = useState(initial.jengo);
  const [dayosisi, setDayosisi] = useState(initial.dayosisi);

  function save() {
    setError(null);
    const formData = new FormData();
    formData.set("member_id", memberId);
    formData.set("ahadi", ahadi);
    formData.set("jengo", jengo);
    formData.set("dayosisi", dayosisi);

    startTransition(async () => {
      const result = await submitPledge2027(formData);
      if (result.error) {
        setError(result.error);
        return;
      }
      setOpen(false);
      window.dispatchEvent(new Event(PLEDGE_2027_SUBMITTED_EVENT));
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {submitted ? "Badilisha ahadi" : "Weka ahadi"}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (pending) return;
          setOpen(next);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ahadi ya 2027</DialogTitle>
            <DialogDescription>{PLEDGE_CAMPAIGN_BANNER}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="pledge-2027-ahadi">{pledgeLabels.ahadi}</Label>
              <CurrencyInput
                id="pledge-2027-ahadi"
                name="ahadi"
                value={ahadi}
                onValueChange={setAhadi}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pledge-2027-jengo">{pledgeLabels.building}</Label>
              <CurrencyInput
                id="pledge-2027-jengo"
                name="jengo"
                value={jengo}
                onValueChange={setJengo}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pledge-2027-dayosisi">{pledgeLabels.fundFull}</Label>
              <CurrencyInput
                id="pledge-2027-dayosisi"
                name="dayosisi"
                value={dayosisi}
                onValueChange={setDayosisi}
              />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <ActionButton type="button" onClick={save} loading={pending} loadingText="Inahifadhi…">
              Hifadhi ahadi
            </ActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
