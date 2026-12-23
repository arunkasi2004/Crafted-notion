import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Keyboard, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { formatCurrency } from '@/lib/format';
import { useCreateAccount, useSaveVoucher } from './hooks';
import {
  ACCOUNT_GROUPS,
  VOUCHER_TYPES,
  isVoucherBalanced,
  type AccountRow,
  type PartyRow,
} from './schemas';
import { TALLY_VOUCHER_SHORTCUTS } from './tally';

interface DraftLine {
  key: string;
  account_id: string;
  debit: string;
  credit: string;
  line_narration: string;
}

export function VoucherEntryGrid({
  accounts,
  parties,
  projects,
  currency,
  tallyMode = false,
}: {
  accounts: AccountRow[];
  parties: PartyRow[];
  projects: Array<{ id: string; name: string }>;
  currency: string;
  tallyMode?: boolean;
}) {
  const saveVoucher = useSaveVoucher();
  const createAccount = useCreateAccount();
  const dateInputRef = useRef<HTMLInputElement>(null);
  const [voucherType, setVoucherType] = useState<(typeof VOUCHER_TYPES)[number]>('Payment');
  const [voucherDate, setVoucherDate] = useState(new Date().toISOString().slice(0, 10));
  const [narration, setNarration] = useState('');
  const [projectId, setProjectId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([
    { key: '1', account_id: '', debit: '', credit: '', line_narration: '' },
    { key: '2', account_id: '', debit: '', credit: '', line_narration: '' },
  ]);
  const [newLedgerOpen, setNewLedgerOpen] = useState(false);
  const [discardWarnOpen, setDiscardWarnOpen] = useState(false);
  const [ledgerCode, setLedgerCode] = useState('');
  const [ledgerName, setLedgerName] = useState('');
  const [ledgerGroup, setLedgerGroup] = useState<(typeof ACCOUNT_GROUPS)[number]>('Expense');
  const [ledgerSide, setLedgerSide] = useState<'Debit' | 'Credit'>('Debit');
  const [ledgerOpening, setLedgerOpening] = useState('0');

  const parsedLines = useMemo(
    () =>
      lines.map((l) => ({
        account_id: l.account_id,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        line_narration: l.line_narration.trim(),
      })),
    [lines]
  );

  const balance = useMemo(() => isVoucherBalanced(parsedLines), [parsedLines]);

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      { key: crypto.randomUUID(), account_id: '', debit: '', credit: '', line_narration: '' },
    ]);
  };

  const removeLine = (key: string) => {
    if (lines.length <= 2) return;
    setLines((prev) => prev.filter((l) => l.key !== key));
  };

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const isDirty = useMemo(
    () =>
      narration.trim().length > 0 ||
      lines.some((l) => l.account_id || Number(l.debit) > 0 || Number(l.credit) > 0),
    [lines, narration]
  );

  const resetDraft = useCallback(() => {
    setNarration('');
    setLines([
      { key: crypto.randomUUID(), account_id: '', debit: '', credit: '', line_narration: '' },
      { key: crypto.randomUUID(), account_id: '', debit: '', credit: '', line_narration: '' },
    ]);
  }, []);

  const handleSubmit = useCallback(async (postNow: boolean) => {
    if (!narration.trim()) {
      toast.error('Voucher narration is required');
      return;
    }
    const filled = parsedLines.filter((l) => l.account_id && (l.debit > 0 || l.credit > 0));
    if (filled.length < 2) {
      toast.error('Select at least 2 accounts with non-zero Debit or Credit');
      return;
    }
    const check = isVoucherBalanced(filled);
    if (!check.balanced) {
      toast.error(`Voucher is out of balance by ${formatCurrency(Math.abs(check.diff), currency)}`);
      return;
    }

    await saveVoucher.mutateAsync({
      voucher_type: voucherType,
      voucher_date: voucherDate,
      narration: narration.trim(),
      project_id: projectId || null,
      party_id: partyId || null,
      post_now: postNow,
      lines: filled,
    });

    resetDraft();
  }, [currency, narration, parsedLines, partyId, projectId, resetDraft, saveVoucher, voucherDate, voucherType]);

  useEffect(() => {
    if (!tallyMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (newLedgerOpen || discardWarnOpen) return;
      if (e.key === 'F2') {
        e.preventDefault();
        dateInputRef.current?.focus();
        return;
      }
      const shortcut = TALLY_VOUCHER_SHORTCUTS.find(
        (s) => s.key === e.key && Boolean(s.altKey) === e.altKey
      );
      if (shortcut) {
        e.preventDefault();
        setVoucherType(shortcut.voucherType);
        toast.info(`Switched voucher to ${shortcut.voucherType} (${shortcut.keyLabel})`);
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setNewLedgerOpen(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        void handleSubmit(true);
        return;
      }
      if (e.key === 'Escape' && isDirty) {
        e.preventDefault();
        setDiscardWarnOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [discardWarnOpen, handleSubmit, isDirty, newLedgerOpen, tallyMode]);

  const handleCreateLedger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledgerCode.trim() || !ledgerName.trim()) {
      toast.error('Enter ledger code and name');
      return;
    }
    await createAccount.mutateAsync({
      code: ledgerCode.trim(),
      name: ledgerName.trim(),
      account_group: ledgerGroup,
      normal_balance: ledgerSide,
      opening_balance: Number(ledgerOpening) || 0,
      opening_side: ledgerSide,
    });
    setLedgerCode('');
    setLedgerName('');
    setLedgerOpening('0');
    setNewLedgerOpen(false);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>Voucher Entry Grid (Double-Entry)</CardTitle>
          <CardDescription>
            Keyboard-first Tally-style grid. Debits must equal Credits before saving or posting.
          </CardDescription>
        </div>
        <Badge variant={balance.balanced ? 'success' : 'warning'}>
          {balance.balanced ? (
            <>
              <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Balanced ({formatCurrency(balance.totalDebit, currency)})
            </>
          ) : (
            `Out of balance: ${formatCurrency(Math.abs(balance.diff), currency)}`
          )}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        {tallyMode && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-secondary/40 p-2">
            <span className="inline-flex items-center gap-1 px-1.5 text-xs font-semibold text-muted-foreground">
              <Keyboard className="h-3.5 w-3.5 text-primary" /> Tally Keys:
            </span>
            <button
              type="button"
              onClick={() => dateInputRef.current?.focus()}
              className="rounded border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-muted"
            >
              F2 Date
            </button>
            {TALLY_VOUCHER_SHORTCUTS.map((sc) => (
              <button
                key={sc.keyLabel}
                type="button"
                onClick={() => setVoucherType(sc.voucherType)}
                className={`rounded border px-2 py-1 text-xs font-medium transition-colors ${
                  voucherType === sc.voucherType
                    ? 'border-[#D9232A] bg-[#D9232A] text-white'
                    : 'border-border bg-background hover:bg-muted'
                }`}
              >
                {sc.keyLabel} {sc.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setNewLedgerOpen(true)}
              className="rounded border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-muted"
            >
              Alt+C New Ledger
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit(true)}
              className="rounded border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-muted"
            >
              Ctrl+A Post
            </button>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label htmlFor="v-type">Voucher type</Label>
            <Select
              id="v-type"
              value={voucherType}
              onChange={(e) => setVoucherType(e.target.value as (typeof VOUCHER_TYPES)[number])}
            >
              {VOUCHER_TYPES.map((vt) => (
                <option key={vt} value={vt}>
                  {vt}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="v-date">Voucher date</Label>
            <Input
              ref={dateInputRef}
              id="v-date"
              type="date"
              value={voucherDate}
              onChange={(e) => setVoucherDate(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="v-project">Project (optional)</Label>
            <Select id="v-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">Studio / Overhead</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="v-party">Party (optional)</Label>
            <Select id="v-party" value={partyId} onChange={(e) => setPartyId(e.target.value)}>
              <option value="">None</option>
              {parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.kind})
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor="v-narration">Narration *</Label>
          <Input
            id="v-narration"
            value={narration}
            onChange={(e) => setNarration(e.target.value)}
            placeholder="Monthly studio rent / vendor settlement / bank transfer"
          />
        </div>

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                <th className="p-2.5">Account</th>
                <th className="p-2.5 w-32 text-right">Debit</th>
                <th className="p-2.5 w-32 text-right">Credit</th>
                <th className="p-2.5">Line note</th>
                <th className="p-2.5 w-12" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {lines.map((line, idx) => (
                <tr key={line.key}>
                  <td className="p-2 min-w-[200px]">
                    <Select
                      aria-label={`Line ${idx + 1} account`}
                      value={line.account_id}
                      onChange={(e) => updateLine(line.key, { account_id: e.target.value })}
                    >
                      <option value="">Select account...</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} — {a.name} ({a.account_group})
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="p-2">
                    <Input
                      aria-label={`Line ${idx + 1} debit`}
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      className="text-right tabular-nums"
                      value={line.debit}
                      onChange={(e) =>
                        updateLine(line.key, {
                          debit: e.target.value,
                          credit: Number(e.target.value) > 0 ? '' : line.credit,
                        })
                      }
                    />
                  </td>
                  <td className="p-2">
                    <Input
                      aria-label={`Line ${idx + 1} credit`}
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      className="text-right tabular-nums"
                      value={line.credit}
                      onChange={(e) =>
                        updateLine(line.key, {
                          credit: e.target.value,
                          debit: Number(e.target.value) > 0 ? '' : line.debit,
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && idx === lines.length - 1) {
                          e.preventDefault();
                          addLine();
                        }
                      }}
                    />
                  </td>
                  <td className="p-2 min-w-[150px]">
                    <Input
                      value={line.line_narration}
                      onChange={(e) => updateLine(line.key, { line_narration: e.target.value })}
                      placeholder="Ref / cheque #"
                    />
                  </td>
                  <td className="p-2 text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={lines.length <= 2}
                      onClick={() => removeLine(line.key)}
                      aria-label="Remove line"
                    >
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-border bg-muted/20 font-semibold tabular-nums">
                <td className="p-2.5">Totals</td>
                <td className="p-2.5 text-right">{formatCurrency(balance.totalDebit, currency)}</td>
                <td className="p-2.5 text-right">{formatCurrency(balance.totalCredit, currency)}</td>
                <td colSpan={2} className="p-2.5 text-xs text-muted-foreground">
                  {balance.balanced ? 'Ready to post' : `Difference: ${formatCurrency(Math.abs(balance.diff), currency)}`}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" onClick={addLine}>
            <Plus className="mr-1.5 h-4 w-4" /> Add Line
          </Button>
          <div className="flex flex-wrap gap-2">
            {tallyMode && isDirty && (
              <Button type="button" variant="ghost" onClick={() => setDiscardWarnOpen(true)}>
                Esc Clear
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={saveVoucher.isPending || !balance.balanced}
              onClick={() => void handleSubmit(false)}
            >
              Save Draft
            </Button>
            <Button
              type="button"
              disabled={saveVoucher.isPending || !balance.balanced}
              onClick={() => void handleSubmit(true)}
            >
              Post Voucher
            </Button>
          </div>
        </div>
      </CardContent>

      <Modal
        open={newLedgerOpen}
        onClose={() => setNewLedgerOpen(false)}
        title="Create Ledger Account (Alt+C)"
        description="Add a ledger inline without losing your current voucher lines."
      >
        <form onSubmit={(e) => void handleCreateLedger(e)} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="nl-code">Ledger code *</Label>
              <Input
                id="nl-code"
                value={ledgerCode}
                onChange={(e) => setLedgerCode(e.target.value)}
                placeholder="e.g. 5210"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="nl-group">Account group *</Label>
              <Select
                id="nl-group"
                value={ledgerGroup}
                onChange={(e) => {
                  const g = e.target.value as (typeof ACCOUNT_GROUPS)[number];
                  setLedgerGroup(g);
                  setLedgerSide(g === 'Asset' || g === 'Expense' ? 'Debit' : 'Credit');
                }}
              >
                {ACCOUNT_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="nl-name">Ledger name *</Label>
            <Input
              id="nl-name"
              value={ledgerName}
              onChange={(e) => setLedgerName(e.target.value)}
              placeholder="e.g. Studio Travel & Logistics"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="nl-open">Opening balance</Label>
              <Input
                id="nl-open"
                type="number"
                step="0.01"
                min="0"
                value={ledgerOpening}
                onChange={(e) => setLedgerOpening(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="nl-side">Opening side</Label>
              <Select
                id="nl-side"
                value={ledgerSide}
                onChange={(e) => setLedgerSide(e.target.value as 'Debit' | 'Credit')}
              >
                <option value="Debit">Debit</option>
                <option value="Credit">Credit</option>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewLedgerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createAccount.isPending}>
              {createAccount.isPending ? 'Saving…' : 'Create Ledger'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={discardWarnOpen}
        onClose={() => setDiscardWarnOpen(false)}
        title="Discard Unsaved Voucher?"
        description="You have unsaved entries in the current voucher grid."
      >
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={() => setDiscardWarnOpen(false)}>
            Keep Editing
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              resetDraft();
              setDiscardWarnOpen(false);
            }}
          >
            Discard Draft
          </Button>
        </div>
      </Modal>
    </Card>
  );
}
