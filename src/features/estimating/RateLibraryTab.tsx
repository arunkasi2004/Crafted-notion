import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Download, Layers, Plus, Search, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { downloadCsvFile, parseCsv } from '@/lib/csv';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import {
  useArchiveRateItem,
  useAssemblies,
  useCreateAssembly,
  useCreateRateItem,
  useRateItemCosts,
  useRateItems,
} from './hooks';
import { RATE_CATEGORIES, rateItemFormSchema, type RateItemFormInput } from './schemas';

export function RateLibraryTab() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'owner' || profile?.role === 'manager';
  const { data: settings } = useSettings();
  const currency = settings?.currency ?? DEFAULT_SETTINGS.currency;

  const [subTab, setSubTab] = useState<'rates' | 'assemblies'>('rates');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);

  const { data: rateItems = [], isLoading: ratesLoading, refetch: refetchRates } = useRateItems(debouncedSearch);
  const { data: rateCosts = [] } = useRateItemCosts();
  const { data: assemblies = [], isLoading: assembliesLoading } = useAssemblies();

  const createRate = useCreateRateItem();
  const archiveRate = useArchiveRateItem();
  const createAssembly = useCreateAssembly();

  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [assemblyModalOpen, setAssemblyModalOpen] = useState(false);

  const costByRateId = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rateCosts) {
      if (!map.has(row.rate_item_id)) {
        map.set(row.rate_item_id, Number(row.total_cost ?? 0));
      }
    }
    return map;
  }, [rateCosts]);

  const rateForm = useForm<RateItemFormInput>({
    resolver: zodResolver(rateItemFormSchema),
    defaultValues: {
      code: '',
      name: '',
      category: 'material',
      unit: 'sq ft',
      client_rate: 0,
      default_waste_pct: 0,
      taxable: true,
      effective_from: new Date().toISOString().slice(0, 10),
      material_cost: 0,
      labour_cost: 0,
      equipment_cost: 0,
      notes: '',
    },
  });

  const [asmCode, setAsmCode] = useState('');
  const [asmName, setAsmName] = useState('');
  const [asmUnit, setAsmUnit] = useState('sq ft');
  const [asmCategory, setAsmCategory] = useState('Interior Works');
  const [asmLines, setAsmLines] = useState<
    Array<{ rate_item_id: string; description: string; unit: string; quantity_per_unit: number; waste_pct: number }>
  >([]);

  const handleSaveRate = rateForm.handleSubmit(async (values) => {
    await createRate.mutateAsync(values);
    rateForm.reset();
    setRateModalOpen(false);
  });

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isAdmin) return;
    try {
      const text = await file.text();
      const { headers, rows } = parseCsv(text);
      if (rows.length === 0) {
        toast.error('CSV has no rows');
        return;
      }
      const lowerHeaders = headers.map((h) => h.trim().toLowerCase());
      const col = (name: string) => lowerHeaders.indexOf(name);
      const codeIdx = col('code');
      const nameIdx = col('name');
      if (codeIdx === -1 || nameIdx === -1) {
        toast.error('CSV must have code and name columns');
        return;
      }
      const catIdx = col('category');
      const unitIdx = col('unit');
      const rateIdx = col('client_rate') >= 0 ? col('client_rate') : col('rate');
      const wasteIdx = col('default_waste_pct') >= 0 ? col('default_waste_pct') : col('waste');
      const payload = rows
        .filter((r) => r[codeIdx]?.trim() && r[nameIdx]?.trim())
        .map((r) => {
          const rawCat = catIdx >= 0 ? r[catIdx]?.trim().toLowerCase() : 'material';
          return {
            code: r[codeIdx].trim().toUpperCase(),
            name: r[nameIdx].trim(),
            category: RATE_CATEGORIES.includes(rawCat as never) ? rawCat : 'material',
            unit: unitIdx >= 0 && r[unitIdx]?.trim() ? r[unitIdx].trim() : 'sq ft',
            client_rate: rateIdx >= 0 ? Number(r[rateIdx]) || 0 : 0,
            default_waste_pct: wasteIdx >= 0 ? Number(r[wasteIdx]) || 0 : 0,
            taxable: true,
            created_by: user?.id ?? null,
          };
        });
      if (payload.length === 0) {
        toast.error('No valid code/name rows found in CSV');
        return;
      }
      const { error } = await supabase.from('rate_items').insert(payload);
      if (error) throw error;
      await refetchRates();
      toast.success(`Imported ${payload.length} rate items`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleExportCsv = () => {
    downloadCsvFile(
      'crafted-notion-rate-library.csv',
      [
        'Code',
        'Name',
        'Category',
        'Unit',
        'Client Rate',
        ...(isAdmin ? ['Studio Cost'] : []),
        'Waste %',
        'Effective From',
      ],
      rateItems.map((r) => [
        r.code,
        r.name,
        r.category,
        r.unit,
        r.client_rate,
        ...(isAdmin ? [costByRateId.get(r.id) ?? ''] : []),
        r.default_waste_pct,
        r.effective_from,
      ])
    );
  };

  const handleAddAsmLine = () => {
    const first = rateItems[0];
    setAsmLines((prev) => [
      ...prev,
      {
        rate_item_id: first?.id ?? '',
        description: first?.name ?? 'Line item',
        unit: first?.unit ?? 'sq ft',
        quantity_per_unit: 1,
        waste_pct: first?.default_waste_pct ?? 0,
      },
    ]);
  };

  const handleSaveAssembly = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!asmCode.trim() || !asmName.trim()) {
      toast.error('Assembly code and name are required');
      return;
    }
    await createAssembly.mutateAsync({
      code: asmCode,
      name: asmName,
      category: asmCategory,
      unit: asmUnit,
      lines: asmLines.map((l) => ({
        rate_item_id: l.rate_item_id || null,
        description: l.description,
        unit: l.unit,
        quantity_per_unit: l.quantity_per_unit,
        waste_pct: l.waste_pct,
      })),
    });
    setAsmCode('');
    setAsmName('');
    setAsmLines([]);
    setAssemblyModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-border bg-card p-1">
          <Button
            type="button"
            size="sm"
            variant={subTab === 'rates' ? 'default' : 'ghost'}
            onClick={() => setSubTab('rates')}
          >
            Rate Items ({rateItems.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={subTab === 'assemblies' ? 'default' : 'ghost'}
            onClick={() => setSubTab('assemblies')}
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            <span>Assemblies ({assemblies.length})</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === 'rates' ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={handleExportCsv}>
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Export CSV</span>
              </Button>
              {isAdmin && (
                <>
                  <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-sm font-medium hover:bg-secondary">
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    <span>Import CSV</span>
                    <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleImportCsv} />
                  </label>
                  <Button type="button" size="sm" onClick={() => setRateModalOpen(true)}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>New Rate</span>
                  </Button>
                </>
              )}
            </>
          ) : (
            isAdmin && (
              <Button type="button" size="sm" onClick={() => setAssemblyModalOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>New Assembly</span>
              </Button>
            )
          )}
        </div>
      </div>

      {subTab === 'rates' ? (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Studio Rate Library</CardTitle>
                <CardDescription>
                  Standardized unit rates for estimating and BOQs.{' '}
                  {isAdmin ? 'Cost breakdowns visible to Owner/Manager only.' : 'Client rates shown.'}
                </CardDescription>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search code or name…"
                  className="pl-9"
                />
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {ratesLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : rateItems.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No rate items yet. Add rates manually or import a CSV schedule.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-3">Code</th>
                      <th className="py-2.5 pr-3">Name</th>
                      <th className="py-2.5 pr-3">Category</th>
                      <th className="py-2.5 pr-3">Unit</th>
                      <th className="py-2.5 pr-3 text-right">Client Rate</th>
                      {isAdmin && <th className="py-2.5 pr-3 text-right">Total Cost</th>}
                      <th className="py-2.5 pr-3 text-right">Waste %</th>
                      {isAdmin && <th className="py-2.5 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 tabular-nums">
                    {rateItems.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2.5 pr-3 font-mono text-xs font-semibold">{item.code}</td>
                        <td className="py-2.5 pr-3 font-medium">{item.name}</td>
                        <td className="py-2.5 pr-3">
                          <Badge variant="outline">{item.category}</Badge>
                        </td>
                        <td className="py-2.5 pr-3">{item.unit}</td>
                        <td className="py-2.5 pr-3 text-right font-medium">
                          {formatCurrency(item.client_rate, currency)}
                        </td>
                        {isAdmin && (
                          <td className="py-2.5 pr-3 text-right text-muted-foreground">
                            {costByRateId.has(item.id)
                              ? formatCurrency(costByRateId.get(item.id)!, currency)
                              : '—'}
                          </td>
                        )}
                        <td className="py-2.5 pr-3 text-right">{item.default_waste_pct}%</td>
                        {isAdmin && (
                          <td className="py-2.5 text-right">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Archive ${item.name}`}
                              onClick={() => archiveRate.mutate(item.id)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {assembliesLoading ? (
            <Skeleton className="h-36 w-full" />
          ) : assemblies.length === 0 ? (
            <Card className="md:col-span-2">
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                No assemblies configured yet. Combine multiple rate items into reusable studio recipes.
              </CardContent>
            </Card>
          ) : (
            assemblies.map((asm) => (
              <Card key={asm.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-muted-foreground">{asm.code}</p>
                      <CardTitle className="text-lg">{asm.name}</CardTitle>
                    </div>
                    <Badge>{asm.unit}</Badge>
                  </div>
                  <CardDescription>{asm.category}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-1.5 text-sm">
                  {(asm.assembly_lines ?? []).map((line) => (
                    <div key={line.id} className="flex items-center justify-between border-t border-border/50 pt-1.5">
                      <span className="truncate pr-2">{line.description}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {line.quantity_per_unit} {line.unit} (+{line.waste_pct}%)
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {/* New Rate Item Modal */}
      <Modal
        open={rateModalOpen}
        onClose={() => setRateModalOpen(false)}
        title="New Rate Library Item"
        description="Set standard client billing rate and optional studio cost breakdown."
      >
        <form onSubmit={handleSaveRate} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="rate-code">Code *</Label>
              <Input id="rate-code" placeholder="FLR-001" {...rateForm.register('code')} />
            </div>
            <div>
              <Label htmlFor="rate-cat">Category *</Label>
              <Select
                id="rate-cat"
                value={rateForm.watch('category')}
                onChange={(e) =>
                  rateForm.setValue('category', e.target.value as RateItemFormInput['category'])
                }
              >
                {RATE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="rate-name">Description / Name *</Label>
            <Input id="rate-name" placeholder="Italian Marble Flooring (Supply & Lay)" {...rateForm.register('name')} />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="rate-unit">Unit *</Label>
              <Input id="rate-unit" placeholder="sq ft" {...rateForm.register('unit')} />
            </div>
            <div>
              <Label htmlFor="rate-client">Client Rate</Label>
              <Input id="rate-client" type="number" step="0.01" inputMode="decimal" {...rateForm.register('client_rate')} />
            </div>
            <div>
              <Label htmlFor="rate-waste">Waste %</Label>
              <Input id="rate-waste" type="number" step="0.1" inputMode="decimal" {...rateForm.register('default_waste_pct')} />
            </div>
          </div>

          {isAdmin && (
            <div className="rounded-xl border border-border bg-secondary/40 p-3 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Internal Studio Cost (Owner & Manager only)
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="cost-mat">Material</Label>
                  <Input id="cost-mat" type="number" step="0.01" inputMode="decimal" {...rateForm.register('material_cost')} />
                </div>
                <div>
                  <Label htmlFor="cost-lab">Labour</Label>
                  <Input id="cost-lab" type="number" step="0.01" inputMode="decimal" {...rateForm.register('labour_cost')} />
                </div>
                <div>
                  <Label htmlFor="cost-eq">Equipment</Label>
                  <Input id="cost-eq" type="number" step="0.01" inputMode="decimal" {...rateForm.register('equipment_cost')} />
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRateModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createRate.isPending}>
              {createRate.isPending ? 'Saving…' : 'Save rate'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* New Assembly Modal */}
      <Modal
        open={assemblyModalOpen}
        onClose={() => setAssemblyModalOpen(false)}
        title="New Studio Assembly"
        description="Group rate library lines into a reusable composite recipe."
      >
        <form onSubmit={handleSaveAssembly} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="asm-code">Code *</Label>
              <Input id="asm-code" value={asmCode} onChange={(e) => setAsmCode(e.target.value)} placeholder="ASM-FC1" />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="asm-name">Assembly Name *</Label>
              <Input
                id="asm-name"
                value={asmName}
                onChange={(e) => setAsmName(e.target.value)}
                placeholder="Gypsum False Ceiling + Cove"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="asm-cat">Category</Label>
              <Input id="asm-cat" value={asmCategory} onChange={(e) => setAsmCategory(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="asm-unit">Output Unit</Label>
              <Input id="asm-unit" value={asmUnit} onChange={(e) => setAsmUnit(e.target.value)} />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Component Lines</Label>
              <Button type="button" size="sm" variant="outline" onClick={handleAddAsmLine}>
                <Plus className="h-3.5 w-3.5" /> Add line
              </Button>
            </div>
            {asmLines.map((line, idx) => (
              <div key={idx} className="grid gap-2 rounded-lg border border-border p-2.5 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <Select
                    value={line.rate_item_id}
                    onChange={(e) => {
                      const rid = e.target.value;
                      const picked = rateItems.find((r) => r.id === rid);
                      setAsmLines((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                rate_item_id: rid,
                                description: picked?.name ?? row.description,
                                unit: picked?.unit ?? row.unit,
                              }
                            : row
                        )
                      );
                    }}
                  >
                    {rateItems.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.code} — {r.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="sm:col-span-3">
                  <Input
                    type="number"
                    step="0.01"
                    value={line.quantity_per_unit}
                    onChange={(e) =>
                      setAsmLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, quantity_per_unit: Number(e.target.value) } : r))
                      )
                    }
                    placeholder="Qty"
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    type="number"
                    step="0.1"
                    value={line.waste_pct}
                    onChange={(e) =>
                      setAsmLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, waste_pct: Number(e.target.value) } : r))
                      )
                    }
                    placeholder="Waste %"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAssemblyModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createAssembly.isPending}>
              {createAssembly.isPending ? 'Saving…' : 'Save assembly'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
