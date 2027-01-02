"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { updateChairPledgeSeedRow } from "@/lib/actions/chair-pledges";
import type { ChairPledgeSeedRow } from "@/lib/pledges/chair-pledges";
import { moneyAmount, normalizeChairAmounts } from "@/lib/pledges/chair-pledges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CurrencyInput } from "@/components/ui/currency-input";
import { ActionButton } from "@/components/ui/action-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatAmountTZS } from "@/lib/format/amount";
import { formatAmountInputDisplay } from "@/lib/format/currency-input";
import { ChairPledgeExportButtons } from "../chairs-export-buttons";

export function ChairPledgePreviewTable({ rows }: { rows: ChairPledgeSeedRow[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<ChairPledgeSeedRow | null>(null);
  const [fullName, setFullName] = useState("");
  const [offeringNumber, setOfferingNumber] = useState("");
  const [pledged, setPledged] = useState("");
  const [cash, setCash] = useState("");
  const [bank, setBank] = useState("");
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => {
      return (
        row.offering_number.toLowerCase().includes(q) ||
        row.full_name.toLowerCase().includes(q) ||
        row.display_name.toLowerCase().includes(q) ||
        row.sibling_offering_numbers.join(" ").toLowerCase().includes(q)
      );
    });
  }, [rows, query]);

  const totals = useMemo(() => {
    const seen = new Set<string>();
    let pledged_amount = 0;
    let paid_cash = 0;
    let paid_bank = 0;
    let paid_total = 0;
    let balance = 0;
    for (const row of filtered) {
      if (seen.has(row.group_id)) continue;
      seen.add(row.group_id);
      pledged_amount += row.pledged_amount;
      paid_cash += row.paid_cash;
      paid_bank += row.paid_bank;
      paid_total += row.paid_total;
      balance += row.balance;
    }
    return { pledged_amount, paid_cash, paid_bank, paid_total, balance, families: seen.size };
  }, [filtered]);

  function openEdit(row: ChairPledgeSeedRow) {
    setEditing(row);
    setFullName(row.full_name);
    setOfferingNumber(row.offering_number);
    setPledged(formatAmountInputDisplay(row.pledged_amount));
    setCash(formatAmountInputDisplay(row.paid_cash));
    setBank(formatAmountInputDisplay(row.paid_bank));
    setErr(null);
  }

  async function onSave() {
    if (!editing || pending) return;
    setPending(true);
    setErr(null);
    try {
      const amounts = normalizeChairAmounts({
        pledged_amount: moneyAmount(pledged),
        paid_cash: moneyAmount(cash),
        paid_bank: moneyAmount(bank),
      });
      const res = await updateChairPledgeSeedRow({
        seedId: editing.id,
        offering_number: offeringNumber,
        full_name: fullName,
        amounts,
      });
      if ("error" in res && res.error) {
        setErr(res.error);
        return;
      }
      setEditing(null);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name or offering number"
          className="sm:max-w-xs"
        />
        <ChairPledgeExportButtons rows={filtered} />
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Offering number</TableHead>
              <TableHead className="text-right">Ahadi</TableHead>
              <TableHead className="text-right">Cash</TableHead>
              <TableHead className="text-right">Bank</TableHead>
              <TableHead className="text-right">Paid total</TableHead>
              <TableHead className="text-right">Bakaa</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-sm text-muted-foreground">
                  No chair pledge seeds uploaded yet.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.full_name}</TableCell>
                  <TableCell>
                    {row.offering_number}
                    {row.sibling_offering_numbers.length > 1 ? (
                      <span className="block text-xs text-muted-foreground">
                        Family: {row.sibling_offering_numbers.join(" / ")}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right">{formatAmountTZS(row.pledged_amount)}</TableCell>
                  <TableCell className="text-right">{formatAmountTZS(row.paid_cash)}</TableCell>
                  <TableCell className="text-right">{formatAmountTZS(row.paid_bank)}</TableCell>
                  <TableCell className="text-right">{formatAmountTZS(row.paid_total)}</TableCell>
                  <TableCell className="text-right">{formatAmountTZS(row.balance)}</TableCell>
                  <TableCell className="text-right">
                    <Button type="button" size="sm" variant="outline" onClick={() => openEdit(row)}>
                      Edit
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
          {filtered.length ? (
            <TableFooter>
              <TableRow>
                <TableCell colSpan={2}>
                  Totals ({totals.families} {totals.families === 1 ? "family" : "families"}; each family counted once)
                </TableCell>
                <TableCell className="text-right">{formatAmountTZS(totals.pledged_amount)}</TableCell>
                <TableCell className="text-right">{formatAmountTZS(totals.paid_cash)}</TableCell>
                <TableCell className="text-right">{formatAmountTZS(totals.paid_bank)}</TableCell>
                <TableCell className="text-right">{formatAmountTZS(totals.paid_total)}</TableCell>
                <TableCell className="text-right">{formatAmountTZS(totals.balance)}</TableCell>
                <TableCell />
              </TableRow>
            </TableFooter>
          ) : null}
        </Table>
      </div>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit chair pledge</DialogTitle>
            <DialogDescription>
              Amounts are stored at family level. Saving this row updates the shared ahadi / paid /
              bakaa for every offering number in the family.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-2">
              <Label htmlFor="edit-name">Name</Label>
              <Input id="edit-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-offering">Offering number</Label>
              <Input
                id="edit-offering"
                value={offeringNumber}
                onChange={(e) => setOfferingNumber(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="edit-pledged">Ahadi</Label>
                <CurrencyInput id="edit-pledged" value={pledged} onValueChange={setPledged} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-cash">Cash</Label>
                <CurrencyInput id="edit-cash" value={cash} onValueChange={setCash} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-bank">Bank</Label>
                <CurrencyInput id="edit-bank" value={bank} onValueChange={setBank} />
              </div>
            </div>
            {err ? <p className="text-sm text-destructive">{err}</p> : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <ActionButton type="button" loading={pending} onClick={() => void onSave()}>
              Save row
            </ActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
