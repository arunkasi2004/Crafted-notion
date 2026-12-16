import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { supabase } from '@/lib/supabase';
import { useLookupValues, useTeamProfiles } from './hooks';

export interface ContractorRow {
  id: string;
  name: string;
  trade: string;
  phone: string | null;
  email: string | null;
  profile_id: string | null;
  notes: string | null;
}

export function TradesSection() {
  const { profile, user } = useAuth();
  const canEdit = profile?.role === 'owner' || profile?.role === 'manager' || profile?.role === 'designer';
  const queryClient = useQueryClient();

  const { data: trades = [] } = useLookupValues('trade');
  const { data: team = [] } = useTeamProfiles();
  const contractorProfiles = team.filter((m) => m.active && m.role === 'site_engineer');

  const { data: contractors = [] } = useQuery({
    queryKey: ['contractors'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('contractors')
        .select('*')
        .is('archived_at', null)
        .order('trade', { ascending: true })
        .order('name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as ContractorRow[];
    },
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    trade: 'Carpentry',
    phone: '',
    email: '',
    profile_id: '',
    notes: '',
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('Contractor name is required');
      return;
    }
    const { error } = await supabase.from('contractors').insert({
      name: form.name.trim(),
      trade: form.trade,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      profile_id: form.profile_id || null,
      notes: form.notes.trim() || null,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setForm({ name: '', trade: trades[0]?.label ?? 'Carpentry', phone: '', email: '', profile_id: '', notes: '' });
    setModalOpen(false);
    void queryClient.invalidateQueries({ queryKey: ['contractors'] });
    toast.success('Contractor added');
  };

  const handleArchive = async (id: string) => {
    const { error } = await supabase
      .from('contractors')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', id);
    if (error) {
      toast.error(error.message);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['contractors'] });
    toast('Contractor archived', {
      duration: 10_000,
      action: {
        label: 'Undo',
        onClick: async () => {
          await supabase.from('contractors').update({ archived_at: null }).eq('id', id);
          void queryClient.invalidateQueries({ queryKey: ['contractors'] });
        },
      },
    });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Wrench className="h-5 w-5 text-primary" />
            <span>Trades &amp; Contractors</span>
          </CardTitle>
          <CardDescription>
            Manage site trades and optionally link a contractor login account (they only see assigned work).
          </CardDescription>
        </div>
        {canEdit && (
          <Button type="button" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Add contractor</span>
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {contractors.length === 0 ? (
          <p className="text-base text-muted-foreground">No contractors added yet.</p>
        ) : (
          contractors.map((c) => (
            <div
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground">{c.name}</span>
                  <Badge variant="outline">{c.trade}</Badge>
                  {c.profile_id && <Badge>Login linked</Badge>}
                </div>
                <p className="text-sm text-muted-foreground">
                  {[c.phone, c.email].filter(Boolean).join(' · ') || 'No phone/email'}
                </p>
              </div>
              {canEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Archive ${c.name}`}
                  onClick={() => void handleArchive(c.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))
        )}
      </CardContent>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add contractor">
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <Label htmlFor="ct-name">Name / Team *</Label>
            <Input
              id="ct-name"
              placeholder="Ramesh Carpentry"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="ct-trade">Trade *</Label>
              <Select
                id="ct-trade"
                value={form.trade}
                onChange={(e) => setForm((f) => ({ ...f, trade: e.target.value }))}
              >
                {(trades.length > 0
                  ? trades.map((t) => t.label)
                  : ['Carpentry', 'Electrical', 'Plumbing', 'Painting', 'Civil & Flooring']
                ).map((label) => (
                  <option key={label} value={label}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="ct-login">Linked login account (optional)</Label>
              <Select
                id="ct-login"
                value={form.profile_id}
                onChange={(e) => setForm((f) => ({ ...f, profile_id: e.target.value }))}
              >
                <option value="">Email/Phone only</option>
                {contractorProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="ct-phone">Phone</Label>
              <Input
                id="ct-phone"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="ct-email">Email</Label>
              <Input
                id="ct-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="ct-notes">Notes</Label>
            <Textarea
              id="ct-notes"
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save contractor</Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}
