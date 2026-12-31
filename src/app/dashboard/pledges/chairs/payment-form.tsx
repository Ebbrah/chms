"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  lookupChairPledgeByOfferingNumber,
  recordChairPledgePayment,
} from "@/lib/actions/chair-pledges";
import { ActionButton } from "@/components/ui/action-button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseAmountInput } from "@/lib/format/currency-input";
import { formatAmountTZS } from "@/lib/format/amount";
import { toDisplayCaps } from "@/lib/format/name";
import type { ChairPledgeChannel } from "@/lib/pledges/chair-pledges";

const LOOKUP_DEBOUNCE_MS = 350;

type LookupRow = {
  offeringNumber: string;
  fullName: string;
  displayName: string;
  siblingOfferingNumbers: string[];
  pledged_amount: number;
  paid_total: number;
  balance: number;
};

export function ChairPledgePaymentForm() {
  const router = useRouter();
  const [offeringNumber, setOfferingNumber] = useState("");
  const [amount, setAmount] = useState("");
  const [channel, setChannel] = useState<ChairPledgeChannel>("cash");
  const [lookup, setLookup] = useState<LookupRow | null>(null);
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const lookupSeq = useRef(0);

  const runLookup = useCallback(async (query: string) => {
    const q = query.trim();
    if (!q) {
      setLookup(null);
      return;
    }
    const seq = ++lookupSeq.current;
    const res = await lookupChairPledgeByOfferingNumber(q);
    if (seq !== lookupSeq.current) return;
    if ("error" in res && res.error) {
      setErr(res.error);
      setLookup(null);
      return;
    }
    setErr(null);
    if ("found" in res && res.found && res.row) {
      setLookup(res.row);
      setOfferingNumber(res.row.offeringNumber);
    } else {
      setLookup(null);
    }
  }, []);

  useEffect(() => {
    const q = offeringNumber.trim();
    if (!q) {
      setLookup(null);
      return;
    }
    const handle = window.setTimeout(() => {
      void runLookup(q);
    }, LOOKUP_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [offeringNumber, runLookup]);

  async function onSave() {
    if (pending) return;
    setMsg(null);
    setErr(null);
    if (!lookup) {
      setErr("Hakuna ahadi ya viti yenye namba hii ya sadaka.");
      return;
    }
    const paid = parseAmountInput(amount);
    if (paid <= 0) {
      setErr("Enter the amount paid.");
      return;
    }
    setPending(true);
    try {
      const res = await recordChairPledgePayment({
        offeringNumber: lookup.offeringNumber,
        amount: paid,
        channel,
      });
      if ("error" in res && res.error) {
        setErr(res.error);
        return;
      }
      if (!("ok" in res) || !res.ok) {
        setErr("Could not record the payment.");
        return;
      }
      setMsg(
        `Added ${formatAmountTZS(paid)} for offering ${res.offeringNumber}. Paid total is now ${formatAmountTZS(res.paid_total)}; bakaa ${formatAmountTZS(res.balance)}.`,
      );
      setAmount("");
      setLookup({
        ...lookup,
        paid_total: res.paid_total,
        balance: res.balance,
      });
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor="chair-offering">Offering number</Label>
        <Input
          id="chair-offering"
          value={offeringNumber}
          onChange={(e) => setOfferingNumber(e.target.value)}
          placeholder="e.g. 0123"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="chair-paid">Amount paid</Label>
        <CurrencyInput id="chair-paid" value={amount} onValueChange={setAmount} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="chair-channel">Paid via</Label>
        <select
          id="chair-channel"
          className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
          value={channel}
          onChange={(e) => setChannel(e.target.value === "bank" ? "bank" : "cash")}
        >
          <option value="cash">Cash</option>
          <option value="bank">Bank</option>
        </select>
      </div>
      <div className="flex items-end">
        <ActionButton type="button" loading={pending} onClick={() => void onSave()}>
          Add payment
        </ActionButton>
      </div>
      {lookup ? (
        <p className="sm:col-span-2 text-sm text-muted-foreground">
          {toDisplayCaps(lookup.fullName)} · offering {lookup.offeringNumber}
          {lookup.siblingOfferingNumbers.length > 1
            ? ` (family: ${lookup.siblingOfferingNumbers.join(" / ")})`
            : ""}
          . Ahadi {formatAmountTZS(lookup.pledged_amount)}, paid {formatAmountTZS(lookup.paid_total)},
          bakaa {formatAmountTZS(lookup.balance)}.
        </p>
      ) : offeringNumber.trim() ? (
        <p className="sm:col-span-2 text-sm text-muted-foreground">No chair pledge seed for this number yet.</p>
      ) : null}
      {err ? <p className="sm:col-span-2 text-sm text-destructive">{err}</p> : null}
      {msg ? <p className="sm:col-span-2 text-sm text-muted-foreground">{msg}</p> : null}
    </div>
  );
}
