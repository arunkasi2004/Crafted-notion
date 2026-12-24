import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/features/auth/authContext';
import { normalizeEmail, normalizePhone, parseCsv } from '@/lib/csv';
import { humanizeDbError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { LeadRow } from './schemas';

interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
  existingLeads: LeadRow[];
}

type TargetField = 'name' | 'phone' | 'email' | 'source' | 'project_type' | 'rough_budget' | 'city' | 'notes';

const FIELD_OPTIONS: Array<{ key: TargetField; label: string }> = [
  { key: 'name', label: 'Client Name *' },
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email' },
  { key: 'source', label: 'Source' },
  { key: 'project_type', label: 'Project Type' },
  { key: 'rough_budget', label: 'Rough Budget' },
  { key: 'city', label: 'City' },
  { key: 'notes', label: 'Notes' },
];

export function CsvImportModal({ open, onClose, existingLeads }: CsvImportModalProps) {
  const { user, profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';
  const visibleFields = useMemo(
    () => (canSeeMoney ? FIELD_OPTIONS : FIELD_OPTIONS.filter((f) => f.key !== 'rough_budget')),
    [canSeeMoney]
  );
  const queryClient = useQueryClient();
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Partial<Record<TargetField, number>>>({});
  const [importing, setImporting] = useState(false);

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseCsv(text);
    setHeaders(parsed.headers);
    setRows(parsed.rows);

    const autoMap: Partial<Record<TargetField, number>> = {};
    parsed.headers.forEach((h, idx) => {
      const lower = h.toLowerCase();
      if (lower.includes('name')) autoMap.name ??= idx;
      else if (lower.includes('phone') || lower.includes('mobile')) autoMap.phone ??= idx;
      else if (lower.includes('email')) autoMap.email ??= idx;
      else if (lower.includes('source')) autoMap.source ??= idx;
      else if (lower.includes('type')) autoMap.project_type ??= idx;
      else if (lower.includes('budget')) autoMap.rough_budget ??= idx;
      else if (lower.includes('city')) autoMap.city ??= idx;
      else if (lower.includes('note')) autoMap.notes ??= idx;
    });
    setMapping(autoMap);
  };

  const existingPhones = useMemo(
    () => new Set(existingLeads.map((l) => normalizePhone(l.phone)).filter(Boolean)),
    [existingLeads]
  );
  const existingEmails = useMemo(
    () => new Set(existingLeads.map((l) => normalizeEmail(l.email)).filter(Boolean)),
    [existingLeads]
  );

  const analyzed = useMemo(() => {
    const seenPhones = new Set(existingPhones);
    const seenEmails = new Set(existingEmails);

    return rows.map((r, index) => {
      const getVal = (field: TargetField) => {
        const col = mapping[field];
        return col === undefined ? '' : (r[col] ?? '').trim();
      };
      const name = getVal('name');
      const phone = getVal('phone');
      const email = getVal('email');
      const nPhone = normalizePhone(phone);
      const nEmail = normalizeEmail(email);

      const isDuplicate =
        (nPhone && seenPhones.has(nPhone)) || (nEmail && seenEmails.has(nEmail));
      const isValid = name.length >= 2 && Boolean(phone || email);

      if (!isDuplicate && isValid) {
        if (nPhone) seenPhones.add(nPhone);
        if (nEmail) seenEmails.add(nEmail);
      }

      return {
        index,
        name,
        phone,
        email,
        source: getVal('source') || 'Other',
        project_type: getVal('project_type') || 'Full Home Interior',
        rough_budget: getVal('rough_budget') ? Number(getVal('rough_budget')) : null,
        city: getVal('city') || null,
        notes: getVal('notes') || null,
        isDuplicate: Boolean(isDuplicate),
        isValid,
      };
    });
  }, [rows, mapping, existingPhones, existingEmails]);

  const readyRows = analyzed.filter((r) => r.isValid && !r.isDuplicate);
  const duplicateCount = analyzed.filter((r) => r.isDuplicate).length;

  const handleImport = async () => {
    if (readyRows.length === 0) {
      toast.error('No valid, non-duplicate rows to import');
      return;
    }

    setImporting(true);
    try {
      const followUp = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      if (canSeeMoney) {
        const payload = readyRows.map((r) => ({
          name: r.name,
          phone: r.phone || null,
          email: r.email || null,
          source: r.source,
          project_type: r.project_type,
          rough_budget: Number.isFinite(r.rough_budget) ? r.rough_budget : null,
          city: r.city,
          notes: r.notes,
          owner_id: user?.id ?? null,
          next_follow_up: followUp,
          created_by: user?.id ?? null,
        }));

        const { error } = await supabase.from('leads').insert(payload);
        if (error) throw error;
      } else {
        for (const r of readyRows) {
          const { error } = await supabase.rpc('save_designer_lead', {
            p_lead_id: null,
            p_name: r.name,
            p_phone: r.phone || null,
            p_email: r.email || null,
            p_source: r.source,
            p_project_type: r.project_type,
            p_city: r.city,
            p_notes: r.notes,
            p_next_follow_up: followUp,
          });
          if (error) throw error;
        }
      }

      void queryClient.invalidateQueries({ queryKey: ['leads'] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
      toast.success(`Imported ${readyRows.length} leads (${duplicateCount} duplicates skipped)`);
      setHeaders([]);
      setRows([]);
      onClose();
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import leads from CSV"
      description="Map your columns and automatically skip duplicate phone numbers or emails."
      maxWidthClassName="max-w-2xl"
    >
      <div className="space-y-4">
        <div>
          <Label htmlFor="csv-file">Choose CSV file</Label>
          <Input
            id="csv-file"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void handleFileChange(e.target.files?.[0])}
          />
        </div>

        {headers.length > 0 && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {visibleFields.map((f) => (
                <div key={f.key}>
                  <Label htmlFor={`map-${f.key}`}>{f.label}</Label>
                  <Select
                    id={`map-${f.key}`}
                    value={mapping[f.key] ?? ''}
                    onChange={(e) =>
                      setMapping((prev) => ({
                        ...prev,
                        [f.key]: e.target.value === '' ? undefined : Number(e.target.value),
                      }))
                    }
                  >
                    <option value="">— Skip —</option>
                    {headers.map((h, idx) => (
                      <option key={`${h}-${idx}`} value={idx}>
                        {h}
                      </option>
                    ))}
                  </Select>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-secondary/40 p-3">
              <Badge>{readyRows.length} ready to import</Badge>
              <Badge variant="neutral">{duplicateCount} duplicates skipped</Badge>
              <Badge variant="outline">
                {analyzed.filter((r) => !r.isValid).length} invalid
              </Badge>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="button" disabled={importing || readyRows.length === 0} onClick={handleImport}>
                {importing ? 'Importing...' : `Import ${readyRows.length} leads`}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
