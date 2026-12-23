import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Briefcase, CheckCircle2, Plus, Send, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { useRbac } from '@/features/rbac/rbacContextDef';
import { humanizeDbError } from '@/lib/errors';
import { formatCurrency } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { EmployeeRow } from './schemas';
import {
  CANDIDATE_STAGES,
  EMPLOYMENT_TYPES,
  OPENING_STATUSES,
  candidateSchema,
  jobOpeningSchema,
  reviewSchema,
  type CandidateRow,
  type JobOpeningRow,
  type ReviewRow,
} from './reviewsHiringSchemas';

export function ReviewsAndHiringPanel({
  mode,
  employees,
  currency,
}: {
  mode: 'reviews' | 'hiring';
  employees: EmployeeRow[];
  currency: string;
}) {
  const { user, profile } = useAuth();
  const { can } = useRbac();
  const queryClient = useQueryClient();

  const canManageHr = can('hr_employees', 'edit') || can('hr_employees', 'add');
  const myEmp = employees.find((e) => e.user_id === user?.id) ?? null;

  // Reviews form state
  const [revEmpId, setRevEmpId] = useState('');
  const [revCycle, setRevCycle] = useState('Q4 2026');
  const [revStart, setRevStart] = useState('2026-10-01');
  const [revEnd, setRevEnd] = useState('2026-12-31');
  const [revRating, setRevRating] = useState('4.5');
  const [revStrengths, setRevStrengths] = useState('');
  const [revGoals, setRevGoals] = useState('');

  // Hiring opening state
  const [openTitle, setOpenTitle] = useState('');
  const [openDept, setOpenDept] = useState('Design');
  const [openLoc, setOpenLoc] = useState('Studio / Hybrid');
  const [openType, setOpenType] = useState<(typeof EMPLOYMENT_TYPES)[number]>('Full-time');
  const [openCount, setOpenCount] = useState('1');

  // Candidate state
  const [candOpeningId, setCandOpeningId] = useState('');
  const [candName, setCandName] = useState('');
  const [candEmail, setCandEmail] = useState('');
  const [candPhone, setCandPhone] = useState('');
  const [candPortfolio, setCandPortfolio] = useState('');
  const [candSource, setCandSource] = useState('Portfolio / Referral');
  const [candCtc, setCandCtc] = useState('');
  const [candNotes, setCandNotes] = useState('');

  const reviewsQuery = useQuery({
    queryKey: ['hr_reviews'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('reviews')
        .select('*')
        .is('archived_at', null)
        .order('period_end', { ascending: false });
      if (error) throw error;
      return (data ?? []) as ReviewRow[];
    },
    enabled: mode === 'reviews',
  });

  const openingsQuery = useQuery({
    queryKey: ['hr_job_openings'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('job_openings')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as JobOpeningRow[];
    },
    enabled: mode === 'hiring' && canManageHr,
  });

  const candidatesQuery = useQuery({
    queryKey: ['hr_candidates'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('candidates')
        .select('*')
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as CandidateRow[];
    },
    enabled: mode === 'hiring' && canManageHr,
  });

  const createReview = useMutation({
    mutationFn: async (input: typeof reviewSchema._output) => {
      const { error } = await supabase.from('reviews').insert({
        employee_id: input.employee_id,
        reviewer_user_id: user?.id ?? null,
        reviewer_name: profile?.full_name ?? 'Studio Reviewer',
        cycle_label: input.cycle_label,
        period_start: input.period_start,
        period_end: input.period_end,
        rating: input.rating,
        strengths: input.strengths || null,
        goals: input.goals || null,
        comments: input.comments || null,
        status: 'Draft',
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr_reviews'] });
      toast.success('Performance review draft saved');
      setRevStrengths('');
      setRevGoals('');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });

  const updateReviewStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'Shared' | 'Acknowledged' }) => {
      const { error } = await supabase.from('reviews').update({ status }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['hr_reviews'] });
      toast.success(vars.status === 'Shared' ? 'Review shared with employee' : 'Review acknowledged');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });

  const createOpening = useMutation({
    mutationFn: async (input: typeof jobOpeningSchema._output) => {
      const { error } = await supabase.from('job_openings').insert({
        ...input,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr_job_openings'] });
      toast.success('Job opening published');
      setOpenTitle('');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });

  const updateOpeningStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: (typeof OPENING_STATUSES)[number] }) => {
      const { error } = await supabase.from('job_openings').update({ status }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr_job_openings'] });
      toast.success('Opening status updated');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });

  const createCandidate = useMutation({
    mutationFn: async (input: typeof candidateSchema._output) => {
      const { error } = await supabase.from('candidates').insert({
        opening_id: input.opening_id,
        full_name: input.full_name,
        email: input.email || null,
        phone: input.phone || null,
        portfolio_url: input.portfolio_url || null,
        source: input.source,
        expected_ctc: input.expected_ctc ?? null,
        interview_notes: input.interview_notes || null,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr_candidates'] });
      toast.success('Candidate added to pipeline');
      setCandName('');
      setCandEmail('');
      setCandPhone('');
      setCandPortfolio('');
      setCandCtc('');
      setCandNotes('');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });

  const updateCandidateStage = useMutation({
    mutationFn: async ({ id, stage }: { id: string; stage: (typeof CANDIDATE_STAGES)[number] }) => {
      const { error } = await supabase.from('candidates').update({ stage }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr_candidates'] });
      toast.success('Candidate stage updated');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });

  const hireCandidate = useMutation({
    mutationFn: async (candidateId: string) => {
      const { data, error } = await supabase.rpc('convert_candidate_to_employee', {
        p_candidate_id: candidateId,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr_candidates'] });
      void queryClient.invalidateQueries({ queryKey: ['hr_employees'] });
      toast.success('Candidate hired and moved to Employee Onboarding!');
    },
    onError: (err) => toast.error(humanizeDbError(err)),
  });

  if (mode === 'reviews') {
    const reviews = reviewsQuery.data ?? [];
    return (
      <div className="grid gap-6 lg:grid-cols-3">
        {canManageHr && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Award className="h-5 w-5 text-primary" /> New Performance Review
              </CardTitle>
              <CardDescription>Self-review is blocked; share with the employee once ready.</CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = reviewSchema.safeParse({
                    employee_id: revEmpId,
                    cycle_label: revCycle,
                    period_start: revStart,
                    period_end: revEnd,
                    rating: revRating,
                    strengths: revStrengths,
                    goals: revGoals,
                  });
                  if (!parsed.success) {
                    toast.error(parsed.error.issues[0]?.message ?? 'Invalid review');
                    return;
                  }
                  void createReview.mutate(parsed.data);
                }}
                className="space-y-2.5"
              >
                <div className="space-y-1">
                  <Label htmlFor="rv-emp">Employee *</Label>
                  <Select id="rv-emp" value={revEmpId} onChange={(e) => setRevEmpId(e.target.value)}>
                    <option value="">Select team member...</option>
                    {employees
                      .filter((emp) => emp.id !== myEmp?.id)
                      .map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.full_name} ({emp.designation})
                        </option>
                      ))}
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="rv-cyc">Cycle *</Label>
                    <Input id="rv-cyc" value={revCycle} onChange={(e) => setRevCycle(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="rv-rat">Rating (1–5) *</Label>
                    <Input
                      id="rv-rat"
                      type="number"
                      step="0.5"
                      min="1"
                      max="5"
                      value={revRating}
                      onChange={(e) => setRevRating(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="rv-st">From</Label>
                    <Input id="rv-st" type="date" value={revStart} onChange={(e) => setRevStart(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="rv-en">To</Label>
                    <Input id="rv-en" type="date" value={revEnd} onChange={(e) => setRevEnd(e.target.value)} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rv-str">Strengths</Label>
                  <Textarea
                    id="rv-str"
                    value={revStrengths}
                    onChange={(e) => setRevStrengths(e.target.value)}
                    placeholder="Client presentations, detail drawings..."
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rv-goal">Next Cycle Goals</Label>
                  <Textarea
                    id="rv-goal"
                    value={revGoals}
                    onChange={(e) => setRevGoals(e.target.value)}
                    placeholder="Lead 2 turnkey projects independently..."
                  />
                </div>
                <Button type="submit" size="sm" disabled={createReview.isPending}>
                  <Plus className="mr-1.5 h-4 w-4" /> Save Draft Review
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <Card className={canManageHr ? 'lg:col-span-2' : 'lg:col-span-3'}>
          <CardHeader>
            <CardTitle>Performance Reviews ({reviews.length})</CardTitle>
            <CardDescription>Employees see Shared and Acknowledged reviews only.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {reviews.length === 0 ? (
              <p className="text-sm text-muted-foreground">No reviews recorded yet.</p>
            ) : (
              reviews.map((rev) => {
                const emp = employees.find((e) => e.id === rev.employee_id);
                const isOwn = myEmp?.id === rev.employee_id;
                return (
                  <div key={rev.id} className="rounded-xl border border-border p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm">
                          {emp?.full_name ?? 'Employee'} · {rev.cycle_label}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {rev.period_start} to {rev.period_end} · Reviewer: {rev.reviewer_name}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">Rating {rev.rating}/5</Badge>
                        <Badge variant={rev.status === 'Acknowledged' ? 'success' : 'neutral'}>
                          {rev.status}
                        </Badge>
                      </div>
                    </div>
                    {rev.strengths && <p className="text-xs text-foreground">Strengths: {rev.strengths}</p>}
                    {rev.goals && <p className="text-xs text-muted-foreground">Goals: {rev.goals}</p>}
                    <div className="flex flex-wrap gap-2">
                      {rev.status === 'Draft' && canManageHr && !isOwn && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void updateReviewStatus.mutate({ id: rev.id, status: 'Shared' })}
                        >
                          <Send className="mr-1.5 h-3.5 w-3.5" /> Share with Employee
                        </Button>
                      )}
                      {rev.status === 'Shared' && isOwn && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            void updateReviewStatus.mutate({ id: rev.id, status: 'Acknowledged' })
                          }
                        >
                          <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> Acknowledge Review
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // Hiring Pipeline Mode
  if (!canManageHr) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Hiring Pipeline Restricted</CardTitle>
          <CardDescription>Only Owner and HR managers can view and manage job openings and candidates.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const openings = openingsQuery.data ?? [];
  const candidates = candidatesQuery.data ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Briefcase className="h-5 w-5 text-primary" /> Open Roles ({openings.length})
            </CardTitle>
            <CardDescription>Publish design, site, or accounts roles.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = jobOpeningSchema.safeParse({
                  title: openTitle,
                  department: openDept,
                  location: openLoc,
                  employment_type: openType,
                  target_headcount: openCount,
                });
                if (!parsed.success) {
                  toast.error(parsed.error.issues[0]?.message ?? 'Invalid role');
                  return;
                }
                void createOpening.mutate(parsed.data);
              }}
              className="space-y-2 border-b border-border pb-3"
            >
              <Input
                placeholder="Role title (e.g. Junior Interior Designer)"
                value={openTitle}
                onChange={(e) => setOpenTitle(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="Department" value={openDept} onChange={(e) => setOpenDept(e.target.value)} />
                <Select
                  value={openType}
                  onChange={(e) => setOpenType(e.target.value as (typeof EMPLOYMENT_TYPES)[number])}
                >
                  {EMPLOYMENT_TYPES.map((et) => (
                    <option key={et} value={et}>
                      {et}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="Location" value={openLoc} onChange={(e) => setOpenLoc(e.target.value)} />
                <Input
                  type="number"
                  min="1"
                  placeholder="Headcount"
                  value={openCount}
                  onChange={(e) => setOpenCount(e.target.value)}
                />
              </div>
              <Button type="submit" size="sm" disabled={createOpening.isPending}>
                <Plus className="mr-1.5 h-4 w-4" /> Add Opening
              </Button>
            </form>

            {openings.map((op) => (
              <div key={op.id} className="rounded-lg border border-border p-2.5 text-sm space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{op.title}</span>
                  <Select
                    aria-label={`Status for ${op.title}`}
                    value={op.status}
                    className="w-28"
                    onChange={(e) =>
                      void updateOpeningStatus.mutate({
                        id: op.id,
                        status: e.target.value as (typeof OPENING_STATUSES)[number],
                      })
                    }
                  >
                    {OPENING_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </Select>
                </div>
                <p className="text-xs text-muted-foreground">
                  {op.department} · {op.location} · {op.employment_type} (×{op.target_headcount})
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>Add Candidate</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = candidateSchema.safeParse({
                  opening_id: candOpeningId || openings[0]?.id,
                  full_name: candName,
                  email: candEmail,
                  phone: candPhone,
                  portfolio_url: candPortfolio,
                  source: candSource,
                  expected_ctc: candCtc ? Number(candCtc) : undefined,
                  interview_notes: candNotes,
                });
                if (!parsed.success) {
                  toast.error(parsed.error.issues[0]?.message ?? 'Invalid candidate');
                  return;
                }
                void createCandidate.mutate(parsed.data);
              }}
              className="grid gap-2.5 sm:grid-cols-2"
            >
              <Select
                value={candOpeningId || openings[0]?.id || ''}
                onChange={(e) => setCandOpeningId(e.target.value)}
              >
                <option value="">Select opening...</option>
                {openings.map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.title}
                  </option>
                ))}
              </Select>
              <Input
                placeholder="Candidate full name *"
                value={candName}
                onChange={(e) => setCandName(e.target.value)}
              />
              <Input placeholder="Email" value={candEmail} onChange={(e) => setCandEmail(e.target.value)} />
              <Input placeholder="Phone" value={candPhone} onChange={(e) => setCandPhone(e.target.value)} />
              <Input
                placeholder="Portfolio / Behance URL"
                value={candPortfolio}
                onChange={(e) => setCandPortfolio(e.target.value)}
              />
              <Input
                type="number"
                placeholder="Expected Annual CTC"
                value={candCtc}
                onChange={(e) => setCandCtc(e.target.value)}
              />
              <Input
                placeholder="Source (Instagram, LinkedIn, Referral)"
                value={candSource}
                onChange={(e) => setCandSource(e.target.value)}
              />
              <Input
                placeholder="Interview notes"
                value={candNotes}
                onChange={(e) => setCandNotes(e.target.value)}
              />
              <div className="sm:col-span-2">
                <Button type="submit" size="sm" disabled={createCandidate.isPending || openings.length === 0}>
                  <Plus className="mr-1.5 h-4 w-4" /> Add Candidate
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Candidate Pipeline ({candidates.length})</CardTitle>
            <CardDescription>Move through interview stages and convert hired applicants straight to onboarding.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">No candidates added yet.</p>
            ) : (
              candidates.map((cand) => {
                const roleTitle = openings.find((o) => o.id === cand.opening_id)?.title ?? 'Open role';
                return (
                  <div
                    key={cand.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3"
                  >
                    <div>
                      <p className="font-semibold text-sm">
                        {cand.full_name} · <span className="text-muted-foreground">{roleTitle}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {cand.email ?? 'No email'} · {cand.phone ?? 'No phone'} · Source: {cand.source}
                        {cand.expected_ctc ? ` · CTC ${formatCurrency(cand.expected_ctc, currency)}` : ''}
                      </p>
                      {cand.interview_notes && (
                        <p className="text-xs text-muted-foreground mt-0.5">{cand.interview_notes}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        aria-label={`Stage for ${cand.full_name}`}
                        value={cand.stage}
                        className="w-40"
                        disabled={Boolean(cand.converted_employee_id)}
                        onChange={(e) =>
                          void updateCandidateStage.mutate({
                            id: cand.id,
                            stage: e.target.value as (typeof CANDIDATE_STAGES)[number],
                          })
                        }
                      >
                        {CANDIDATE_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </Select>
                      {!cand.converted_employee_id ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={hireCandidate.isPending}
                          onClick={() => void hireCandidate.mutate(cand.id)}
                        >
                          <UserCheck className="mr-1.5 h-3.5 w-3.5" /> Hire → Onboard
                        </Button>
                      ) : (
                        <Badge variant="success">Onboarded</Badge>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
