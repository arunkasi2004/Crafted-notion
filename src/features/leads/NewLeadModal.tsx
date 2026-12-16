import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { useLookupValues, useSettings, useTeamProfiles } from '@/features/settings/hooks';
import { useCreateLead } from './hooks';
import { quickLeadSchema, type QuickLeadInput } from './schemas';

interface NewLeadModalProps {
  open: boolean;
  onClose: () => void;
}

function defaultTomorrowInput(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

export function NewLeadModal({ open, onClose }: NewLeadModalProps) {
  const { profile } = useAuth();
  const canSeeMoney = profile?.role === 'owner' || profile?.role === 'manager';
  const canReassign = profile?.role === 'owner' || profile?.role === 'manager';
  const [showMore, setShowMore] = useState(false);

  const { data: settings } = useSettings();
  const { data: sources = [] } = useLookupValues('source');
  const { data: team = [] } = useTeamProfiles();
  const createLead = useCreateLead();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<QuickLeadInput>({
    resolver: zodResolver(quickLeadSchema),
    defaultValues: {
      source: 'Website',
      project_type: 'Full Home Interior',
      next_follow_up: defaultTomorrowInput(),
    },
  });

  const onSubmit = async (values: QuickLeadInput) => {
    await createLead.mutateAsync({
      values,
      roundRobinEnabled: settings?.round_robin_enabled ?? true,
    });
    reset({
      name: '',
      phone: '',
      email: '',
      source: sources[0]?.label ?? 'Website',
      project_type: 'Full Home Interior',
      next_follow_up: defaultTomorrowInput(),
      owner_id: '',
      rough_budget: '',
      city: '',
      notes: '',
    });
    setShowMore(false);
    onClose();
  };

  const activeDesigners = team.filter((m) => m.active && (m.role === 'designer' || m.role === 'owner'));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New lead"
      description="Capture a new enquiry in under 30 seconds. Every open lead requires a follow-up date."
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <Label htmlFor="lead-name">Client name *</Label>
          <Input id="lead-name" placeholder="Rohan & Priya Nair" {...register('name')} />
          {errors.name && <p className="mt-1 text-sm text-destructive">{errors.name.message}</p>}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="lead-phone">Phone</Label>
            <Input
              id="lead-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+91 98765 43210"
              {...register('phone')}
            />
            {errors.phone && (
              <p className="mt-1 text-sm text-destructive">{errors.phone.message}</p>
            )}
          </div>
          <div>
            <Label htmlFor="lead-email">Email</Label>
            <Input
              id="lead-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="rohan@example.com"
              {...register('email')}
            />
            {errors.email && (
              <p className="mt-1 text-sm text-destructive">{errors.email.message}</p>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="lead-source">Source *</Label>
            <Select id="lead-source" {...register('source')}>
              {(sources.length > 0 ? sources.map((s) => s.label) : ['Website', 'Instagram', 'Referral', 'Walk-in', 'Phone']).map(
                (label) => (
                  <option key={label} value={label}>
                    {label}
                  </option>
                )
              )}
            </Select>
          </div>
          <div>
            <Label htmlFor="lead-type">Project type *</Label>
            <Input
              id="lead-type"
              placeholder="Full Home Interior"
              {...register('project_type')}
            />
            {errors.project_type && (
              <p className="mt-1 text-sm text-destructive">{errors.project_type.message}</p>
            )}
          </div>
        </div>

        <div>
          <Label htmlFor="lead-followup">Next follow-up *</Label>
          <Input id="lead-followup" type="datetime-local" {...register('next_follow_up')} />
          {errors.next_follow_up && (
            <p className="mt-1 text-sm text-destructive">{errors.next_follow_up.message}</p>
          )}
        </div>

        <button
          type="button"
          className="text-sm font-semibold text-primary hover:underline"
          onClick={() => setShowMore((v) => !v)}
        >
          {showMore ? 'Hide extra details' : 'More details'}
        </button>

        {showMore && (
          <div className="space-y-4 border-t border-border pt-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {canSeeMoney && (
                <div>
                  <Label htmlFor="lead-budget">Rough budget</Label>
                  <Input
                    id="lead-budget"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    placeholder="1500000"
                    {...register('rough_budget')}
                  />
                </div>
              )}
              <div>
                <Label htmlFor="lead-city">City</Label>
                <Input id="lead-city" placeholder="Bengaluru" {...register('city')} />
              </div>
            </div>

            {canReassign && (
              <div>
                <Label htmlFor="lead-owner">Assigned designer (blank = round-robin)</Label>
                <Select id="lead-owner" {...register('owner_id')}>
                  <option value="">Auto-assign (Round-robin)</option>
                  {activeDesigners.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name} ({m.role})
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div>
              <Label htmlFor="lead-notes">Notes</Label>
              <Textarea id="lead-notes" placeholder="3BHK in Indiranagar, handover in Q2" {...register('notes')} />
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Saving...' : 'Create lead'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
