import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  HardHat,
  Lock,
  MessageSquare,
  PackageCheck,
  Plus,
  ShieldAlert,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { useProjectDrawings } from '@/features/estimating/hooks';
import { isSupabaseConfigured } from '@/lib/env';
import { humanizeDbError } from '@/lib/errors';
import { compressImageForUpload } from '@/lib/imageCompression';
import { supabase } from '@/lib/supabase';
import { DrawingSnagPinViewer } from './DrawingSnagPinViewer';
import { useProjectDailyReports, useProjectSiteData, useSaveDailyReport } from './hooks';
import {
  MAX_DAILY_REPORT_PHOTOS,
  SNAG_CATEGORIES,
  SNAG_PRIORITIES,
  canAddDailyReportPhoto,
  type SnagRow,
} from './schemas';

const SUB_TABS = [
  { id: 'daily', label: 'Daily Reports' },
  { id: 'snags', label: 'Snags & Pins' },
  { id: 'rfis', label: 'RFIs & Submittals' },
  { id: 'inspections', label: 'Inspections & Minutes' },
  { id: 'stock', label: 'GRN & Site Stock' },
  { id: 'safety', label: 'Safety Log' },
] as const;

type SubTabId = (typeof SUB_TABS)[number]['id'];

export function ProjectSiteOpsTab({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const role = profile?.role ?? 'designer';
  const isAdmin = role === 'owner' || role === 'manager';
  const canVerifyOrAnswer = role !== 'site_engineer';

  const [subTab, setSubTab] = useState<SubTabId>('daily');
  const [busy, setBusy] = useState(false);

  const { reportsQuery, queuedQuery } = useProjectDailyReports(projectId);
  const saveReport = useSaveDailyReport(projectId);
  const { data: drawings = [] } = useProjectDrawings(projectId);
  const {
    snagsQuery,
    rfisQuery,
    submittalsQuery,
    inspectionsQuery,
    minutesQuery,
    stockQuery,
    safetyQuery,
  } = useProjectSiteData(projectId);

  const selectionsQuery = useQuery({
    queryKey: ['project_selections_brief', projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('selections')
        .select('id, status, notes, boards!inner(project_id, name)')
        .eq('boards.project_id', projectId)
        .is('archived_at', null);
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; status: string; notes: string | null }>;
    },
    enabled: Boolean(projectId && isSupabaseConfigured),
  });

  const reports = useMemo(() => reportsQuery.data ?? [], [reportsQuery.data]);
  const queuedReports = useMemo(() => queuedQuery.data ?? [], [queuedQuery.data]);
  const snags = useMemo(() => snagsQuery.data ?? [], [snagsQuery.data]);
  const rfis = useMemo(() => rfisQuery.data ?? [], [rfisQuery.data]);
  const submittals = useMemo(() => submittalsQuery.data ?? [], [submittalsQuery.data]);
  const inspections = useMemo(() => inspectionsQuery.data ?? [], [inspectionsQuery.data]);
  const minutes = useMemo(() => minutesQuery.data ?? [], [minutesQuery.data]);
  const stockRows = useMemo(() => stockQuery.data ?? [], [stockQuery.data]);
  const safetyRows = useMemo(() => safetyQuery.data ?? [], [safetyQuery.data]);

  // ---------------- Daily Report State ----------------
  const todayStr = new Date().toISOString().slice(0, 10);
  const [reportDate, setReportDate] = useState(todayStr);
  const [weather, setWeather] = useState('Clear');
  const [workSummary, setWorkSummary] = useState('');
  const [attendanceHours, setAttendanceHours] = useState('0');
  const [deliveriesSummary, setDeliveriesSummary] = useState('');
  const [reportPhotos, setReportPhotos] = useState<string[]>([]);

  const handleUploadReportPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    if (!canAddDailyReportPhoto(reportPhotos.length, files.length)) {
      toast.error(`Daily reports allow at most ${MAX_DAILY_REPORT_PHOTOS} compressed photos.`);
      e.target.value = '';
      return;
    }
    setBusy(true);
    try {
      const uploaded: string[] = [];
      for (const file of files) {
        const compressed = await compressImageForUpload(file);
        const path = `projects/${projectId}/daily-reports/${reportDate}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.webp`;
        const { error } = await supabase.storage
          .from('studio-files')
          .upload(path, compressed.blob, { contentType: 'image/webp', upsert: false });
        if (error) throw error;
        uploaded.push(path);
      }
      setReportPhotos((prev) => [...prev, ...uploaded]);
      toast.success(`Compressed & uploaded ${uploaded.length} photo(s)`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleAutoPullAttendance = async () => {
    if (!isSupabaseConfigured) return;
    try {
      const { data, error } = await supabase
        .from('time_entries_safe')
        .select('duration_seconds')
        .eq('project_id', projectId)
        .gte('started_at', `${reportDate}T00:00:00Z`)
        .lte('started_at', `${reportDate}T23:59:59Z`);
      if (error) throw error;
      const totalSeconds = (data ?? []).reduce((acc, row) => acc + Number(row.duration_seconds ?? 0), 0);
      setAttendanceHours((totalSeconds / 3600).toFixed(2));
      toast.success(`Pulled ${(totalSeconds / 3600).toFixed(2)} logged hours for ${reportDate}`);
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  const handleSaveDailyReport = async (status: 'Draft' | 'Submitted') => {
    if (!workSummary.trim()) {
      toast.error('Work summary is required');
      return;
    }
    await saveReport.mutateAsync({
      reportDate,
      weather,
      workSummary,
      attendanceHours: Number(attendanceHours) || 0,
      deliveriesSummary,
      photoPaths: reportPhotos,
      status,
    });
    setWorkSummary('');
    setDeliveriesSummary('');
    setReportPhotos([]);
  };

  const handleApproveDailyReport = async (id: string) => {
    const { error } = await supabase.from('daily_reports').update({ status: 'Approved' }).eq('id', id);
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['daily_reports', projectId] });
    toast.success('Daily report approved and locked');
  };

  // ---------------- Snags & Drawing Pins State ----------------
  const [selectedDrawingId, setSelectedDrawingId] = useState('');
  const [activePin, setActivePin] = useState<{ x: number; y: number } | null>(null);
  const [snagTitle, setSnagTitle] = useState('');
  const [snagCategory, setSnagCategory] = useState<(typeof SNAG_CATEGORIES)[number]>('Finishing');
  const [snagPriority, setSnagPriority] = useState<(typeof SNAG_PRIORITIES)[number]>('Medium');
  const [snagDesc, setSnagDesc] = useState('');
  const [beforePhotoPath, setBeforePhotoPath] = useState<string | null>(null);
  const [focusedSnag, setFocusedSnag] = useState<SnagRow | null>(null);

  const handleUploadSnagPhoto = async (file: File, kind: 'before' | 'after', snagId?: string) => {
    setBusy(true);
    try {
      const compressed = await compressImageForUpload(file);
      const path = `projects/${projectId}/snags/${kind}-${Date.now()}.webp`;
      const { error: upErr } = await supabase.storage
        .from('studio-files')
        .upload(path, compressed.blob, { contentType: 'image/webp', upsert: false });
      if (upErr) throw upErr;

      if (kind === 'before') {
        setBeforePhotoPath(path);
        toast.success('Compressed before-photo attached');
      } else if (snagId) {
        const { error: updErr } = await supabase
          .from('snags')
          .update({ after_photo_path: path, status: 'Fixed' })
          .eq('id', snagId);
        if (updErr) throw updErr;
        void queryClient.invalidateQueries({ queryKey: ['snags', projectId] });
        toast.success('After-photo uploaded and snag marked Fixed');
      }
    } catch (err) {
      toast.error(humanizeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSnag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snagTitle.trim()) {
      toast.error('Snag title is required');
      return;
    }
    const nextNum = snags.reduce((max, s) => Math.max(max, s.snag_number), 0) + 1;
    const { error } = await supabase.from('snags').insert({
      project_id: projectId,
      drawing_id: selectedDrawingId || null,
      pin_x: activePin?.x ?? null,
      pin_y: activePin?.y ?? null,
      snag_number: nextNum,
      title: snagTitle.trim(),
      description: snagDesc.trim() || null,
      category: snagCategory,
      priority: snagPriority,
      before_photo_path: beforePhotoPath,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setSnagTitle('');
    setSnagDesc('');
    setBeforePhotoPath(null);
    setActivePin(null);
    void queryClient.invalidateQueries({ queryKey: ['snags', projectId] });
    toast.success(`Snag #${nextNum} logged`);
  };

  const handleUpdateSnagStatus = async (snagId: string, status: 'Open' | 'Fixed' | 'Verified') => {
    const { error } = await supabase.from('snags').update({ status }).eq('id', snagId);
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['snags', projectId] });
    toast.success(`Snag updated to ${status}`);
  };

  const handleExportPdf = async () => {
    try {
      const { downloadSiteReportPdf } = await import('./SiteReportPdfDocument');
      await downloadSiteReportPdf({
        companyName: 'Crafted Notion',
        projectName,
        generatedAt: new Date().toLocaleString(),
        snags,
        reports,
      });
      toast.success('Site Operations PDF downloaded');
    } catch (err) {
      toast.error(humanizeDbError(err));
    }
  };

  // ---------------- RFIs & Submittals State ----------------
  const [rfiSubject, setRfiSubject] = useState('');
  const [rfiQuestion, setRfiQuestion] = useState('');
  const [rfiCostImpact, setRfiCostImpact] = useState(false);
  const [rfiTimeImpact, setRfiTimeImpact] = useState(false);
  const [rfiAnswerDraft, setRfiAnswerDraft] = useState<Record<string, string>>({});

  const [subTitle, setSubTitle] = useState('');
  const [subSpec, setSubSpec] = useState('');
  const [subSelectionId, setSubSelectionId] = useState('');

  const handleCreateRfi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rfiSubject.trim() || !rfiQuestion.trim()) {
      toast.error('RFI subject and question are required');
      return;
    }
    const rfiNum = `RFI-${String(rfis.length + 1).padStart(3, '0')}`;
    const { error } = await supabase.from('rfis').insert({
      project_id: projectId,
      rfi_number: rfiNum,
      subject: rfiSubject.trim(),
      question: rfiQuestion.trim(),
      cost_impact: rfiCostImpact,
      time_impact: rfiTimeImpact,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setRfiSubject('');
    setRfiQuestion('');
    setRfiCostImpact(false);
    setRfiTimeImpact(false);
    void queryClient.invalidateQueries({ queryKey: ['rfis', projectId] });
    toast.success(`${rfiNum} raised`);
  };

  const handleAnswerRfi = async (id: string) => {
    const answer = (rfiAnswerDraft[id] ?? '').trim();
    if (!answer) {
      toast.error('Enter an answer first');
      return;
    }
    const { error } = await supabase
      .from('rfis')
      .update({
        answer,
        status: 'Answered',
        answered_by: user?.id ?? null,
        answered_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['rfis', projectId] });
    toast.success('RFI answered');
  };

  const handleRfiToChangeOrder = async (rfiId: string) => {
    const { error } = await supabase.rpc('rfi_to_change_order', { p_rfi_id: rfiId });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['rfis', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['change_orders', projectId] });
    toast.success('Draft Change Order created from RFI');
  };

  const handleCreateSubmittal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subTitle.trim()) {
      toast.error('Submittal title is required');
      return;
    }
    const subNum = `SUB-${String(submittals.length + 1).padStart(3, '0')}`;
    const { error } = await supabase.from('submittals').insert({
      project_id: projectId,
      selection_id: subSelectionId || null,
      submittal_number: subNum,
      title: subTitle.trim(),
      spec_section: subSpec.trim() || null,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setSubTitle('');
    setSubSpec('');
    setSubSelectionId('');
    void queryClient.invalidateQueries({ queryKey: ['submittals', projectId] });
    toast.success(`${subNum} submitted`);
  };

  const handleReviewSubmittal = async (id: string, status: 'Approved' | 'Revise') => {
    const { error } = await supabase
      .from('submittals')
      .update({
        status,
        reviewed_by: user?.id ?? null,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['submittals', projectId] });
    toast.success(`Submittal marked ${status}`);
  };

  // ---------------- Inspections & Meeting Minutes State ----------------
  const [inspTitle, setInspTitle] = useState('');
  const [inspSignedBy, setInspSignedBy] = useState(profile?.full_name ?? '');
  const [checkItems, setCheckItems] = useState<Array<{ label: string; result: 'Pass' | 'Fail' | 'N/A'; notes: string }>>([
    { label: 'Plumbing pressure test & slope verification', result: 'Pass', notes: '' },
    { label: 'Electrical conduit & DB earth check', result: 'Pass', notes: '' },
  ]);

  const [meetTitle, setMeetTitle] = useState('');
  const [meetDate, setMeetDate] = useState(todayStr);
  const [meetAttendees, setMeetAttendees] = useState('');
  const [meetSummary, setMeetSummary] = useState('');
  const [actionDesc, setActionDesc] = useState('');
  const [actionDue, setActionDue] = useState(todayStr);

  const handleCreateInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspTitle.trim() || checkItems.length === 0) {
      toast.error('Inspection title and at least one check item are required');
      return;
    }
    const { data: insp, error } = await supabase
      .from('inspections')
      .insert({
        project_id: projectId,
        title: inspTitle.trim(),
        signed_by_name: inspSignedBy.trim() || null,
        signed_at: inspSignedBy.trim() ? new Date().toISOString() : null,
        created_by: user?.id ?? null,
      })
      .select('id')
      .single();
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    const { error: resErr } = await supabase.from('inspection_results').insert(
      checkItems.map((c) => ({
        inspection_id: insp.id,
        project_id: projectId,
        check_label: c.label.trim() || 'Inspection check',
        result: c.result,
        notes: c.notes.trim() || null,
        created_by: user?.id ?? null,
      }))
    );
    if (resErr) {
      toast.error(humanizeDbError(resErr));
      return;
    }
    const failCount = checkItems.filter((c) => c.result === 'Fail').length;
    setInspTitle('');
    void queryClient.invalidateQueries({ queryKey: ['inspections', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['snags', projectId] });
    toast.success(
      failCount > 0
        ? `Inspection saved — ${failCount} failed item(s) auto-created Snags`
        : 'Inspection signed and saved'
    );
  };

  const handleCreateMinutes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetTitle.trim()) {
      toast.error('Meeting title is required');
      return;
    }
    const { data: mtg, error } = await supabase
      .from('meeting_minutes')
      .insert({
        project_id: projectId,
        meeting_date: meetDate,
        title: meetTitle.trim(),
        attendees: meetAttendees.trim() || null,
        summary: meetSummary.trim() || null,
        created_by: user?.id ?? null,
      })
      .select('id')
      .single();
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    if (actionDesc.trim()) {
      const { error: actErr } = await supabase.from('action_items').insert({
        meeting_id: mtg.id,
        project_id: projectId,
        description: actionDesc.trim(),
        due_date: actionDue || null,
        assignee_profile_id: profile?.id ?? null,
        created_by: user?.id ?? null,
      });
      if (actErr) {
        toast.error(humanizeDbError(actErr));
        return;
      }
    }
    setMeetTitle('');
    setMeetSummary('');
    setActionDesc('');
    void queryClient.invalidateQueries({ queryKey: ['meeting_minutes', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['tasks', projectId] });
    toast.success('Meeting minutes saved (action item added to Tasks)');
  };

  // ---------------- GRN & Site Stock State ----------------
  const [grnSupplier, setGrnSupplier] = useState('');
  const [grnChallan, setGrnChallan] = useState('');
  const [grnItem, setGrnItem] = useState('');
  const [grnUnit, setGrnUnit] = useState('boxes');
  const [grnReceived, setGrnReceived] = useState('1');
  const [grnDamaged, setGrnDamaged] = useState('0');

  const [issueItem, setIssueItem] = useState('');
  const [issueQty, setIssueQty] = useState('1');
  const [issueTo, setIssueTo] = useState('');

  const handleLogGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnItem.trim()) {
      toast.error('Material item name is required');
      return;
    }
    const grnNum = `GRN-${Date.now().toString().slice(-5)}`;
    const { data: grn, error } = await supabase
      .from('grn')
      .insert({
        project_id: projectId,
        grn_number: grnNum,
        received_date: todayStr,
        supplier_name: grnSupplier.trim() || null,
        challan_number: grnChallan.trim() || null,
        created_by: user?.id ?? null,
      })
      .select('id')
      .single();
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    const { error: lineErr } = await supabase.from('grn_lines').insert({
      grn_id: grn.id,
      project_id: projectId,
      item_name: grnItem.trim(),
      unit: grnUnit.trim() || 'unit',
      received_qty: Number(grnReceived) || 0,
      damaged_qty: Number(grnDamaged) || 0,
      created_by: user?.id ?? null,
    });
    if (lineErr) {
      toast.error(humanizeDbError(lineErr));
      return;
    }
    setGrnItem('');
    setGrnReceived('1');
    setGrnDamaged('0');
    void queryClient.invalidateQueries({ queryKey: ['project_site_stock', projectId] });
    toast.success(`${grnNum} logged and stock receipt updated`);
  };

  const handleIssueStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueItem.trim()) {
      toast.error('Item name is required');
      return;
    }
    const matched = stockRows.find((s) => s.item_name.toLowerCase() === issueItem.trim().toLowerCase());
    const { error } = await supabase.from('stock_movements').insert({
      project_id: projectId,
      item_name: issueItem.trim(),
      unit: matched?.unit ?? 'unit',
      movement_type: 'issue',
      quantity: Number(issueQty) || 0,
      issued_to: issueTo.trim() || null,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setIssueItem('');
    setIssueTo('');
    void queryClient.invalidateQueries({ queryKey: ['project_site_stock', projectId] });
    toast.success('Material issue logged');
  };

  // ---------------- Safety Log State ----------------
  const [safetyDate, setSafetyDate] = useState(todayStr);
  const [safetyKind, setSafetyKind] = useState<
    'Toolbox Talk' | 'Near Miss' | 'Minor Injury' | 'Hazard' | 'PPE Non-Compliance'
  >('Toolbox Talk');
  const [safetySeverity, setSafetySeverity] = useState<'Low' | 'Medium' | 'High'>('Low');
  const [safetyDesc, setSafetyDesc] = useState('');
  const [safetyAction, setSafetyAction] = useState('');

  const handleCreateSafety = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!safetyDesc.trim()) {
      toast.error('Safety description is required');
      return;
    }
    const { error } = await supabase.from('safety_incidents').insert({
      project_id: projectId,
      incident_date: safetyDate,
      kind: safetyKind,
      severity: safetySeverity,
      description: safetyDesc.trim(),
      corrective_action: safetyAction.trim() || null,
      created_by: user?.id ?? null,
    });
    if (error) {
      toast.error(humanizeDbError(error));
      return;
    }
    setSafetyDesc('');
    setSafetyAction('');
    void queryClient.invalidateQueries({ queryKey: ['safety_incidents', projectId] });
    toast.success('Safety log entry recorded');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {SUB_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`min-h-[44px] shrink-0 rounded-full px-4 text-sm font-medium transition-colors ${
                subTab === t.id
                  ? 'bg-[#D9232A] text-white'
                  : 'border border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {queuedReports.length > 0 && (
            <Badge variant="warning">
              <WifiOff className="mr-1 h-3.5 w-3.5" />
              Waiting to sync ({queuedReports.length})
            </Badge>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => void handleExportPdf()}>
            <FileDown className="mr-1.5 h-4 w-4" /> Export Site PDF
          </Button>
        </div>
      </div>

      {subTab === 'daily' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Log Daily Site Report</CardTitle>
              <CardDescription>
                Offline-safe daily log. Compressed photos capped at {MAX_DAILY_REPORT_PHOTOS} per report.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="dr-date">Report date</Label>
                  <Input id="dr-date" type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="dr-weather">Weather</Label>
                  <Input id="dr-weather" value={weather} onChange={(e) => setWeather(e.target.value)} placeholder="Clear / Rain" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="dr-hours">Logged hours</Label>
                  <div className="flex gap-1.5">
                    <Input
                      id="dr-hours"
                      type="number"
                      min="0"
                      step="0.25"
                      value={attendanceHours}
                      onChange={(e) => setAttendanceHours(e.target.value)}
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => void handleAutoPullAttendance()}>
                      Pull
                    </Button>
                  </div>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="dr-summary">Work summary *</Label>
                <Textarea
                  id="dr-summary"
                  rows={3}
                  value={workSummary}
                  onChange={(e) => setWorkSummary(e.target.value)}
                  placeholder="False ceiling framing in living room, tile dry-lay in master bath..."
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dr-deliveries">Deliveries &amp; visitors</Label>
                <Input
                  id="dr-deliveries"
                  value={deliveriesSummary}
                  onChange={(e) => setDeliveriesSummary(e.target.value)}
                  placeholder="12 boxes Statuario porcelain received..."
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dr-photos">
                  Site photos ({reportPhotos.length}/{MAX_DAILY_REPORT_PHOTOS})
                </Label>
                <Input
                  id="dr-photos"
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={busy || reportPhotos.length >= MAX_DAILY_REPORT_PHOTOS}
                  onChange={(e) => void handleUploadReportPhotos(e)}
                />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saveReport.isPending || busy}
                  onClick={() => void handleSaveDailyReport('Draft')}
                >
                  Save Draft
                </Button>
                <Button
                  type="button"
                  disabled={saveReport.isPending || busy}
                  onClick={() => void handleSaveDailyReport('Submitted')}
                >
                  Submit Report
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Submitted &amp; Draft Reports ({reports.length})</CardTitle>
              <CardDescription>Approved reports are database-locked against edits.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {reportsQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : reports.length === 0 ? (
                <p className="text-sm text-muted-foreground">No daily reports logged yet for this project.</p>
              ) : (
                reports.map((rep) => (
                  <div key={rep.id} className="rounded-lg border border-border p-3 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-sm">{rep.report_date}</span>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            rep.status === 'Approved' ? 'success' : rep.status === 'Submitted' ? 'default' : 'neutral'
                          }
                        >
                          {rep.status === 'Approved' && <Lock className="mr-1 h-3 w-3" />}
                          {rep.status}
                        </Badge>
                        {isAdmin && rep.status !== 'Approved' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleApproveDailyReport(rep.id)}
                          >
                            Approve &amp; Lock
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="text-sm text-foreground">{rep.work_summary}</p>
                    <p className="text-xs text-muted-foreground">
                      Weather: {rep.weather || '—'} · Hours: {rep.attendance_hours} · Photos: {rep.photo_paths?.length ?? 0}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'snags' && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Drawing-Pinned Snags ({snags.length})</CardTitle>
                <CardDescription>Click anywhere on the sheet to set normalized pin coordinates.</CardDescription>
              </CardHeader>
              <CardContent>
                <DrawingSnagPinViewer
                  drawings={drawings}
                  selectedDrawingId={selectedDrawingId}
                  onSelectDrawing={setSelectedDrawingId}
                  snags={snags}
                  activePin={activePin}
                  onPickPin={setActivePin}
                  onSelectSnag={setFocusedSnag}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Log New Snag</CardTitle>
                <CardDescription>Site Engineers can log &amp; mark Fixed; Designers/Managers verify.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={(e) => void handleCreateSnag(e)} className="space-y-3">
                  <div className="space-y-1">
                    <Label htmlFor="snag-title">Snag title *</Label>
                    <Input
                      id="snag-title"
                      value={snagTitle}
                      onChange={(e) => setSnagTitle(e.target.value)}
                      placeholder="Tile edge lippage near shower drain"
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="snag-cat">Category</Label>
                      <Select
                        id="snag-cat"
                        value={snagCategory}
                        onChange={(e) => setSnagCategory(e.target.value as (typeof SNAG_CATEGORIES)[number])}
                      >
                        {SNAG_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="snag-pri">Priority</Label>
                      <Select
                        id="snag-pri"
                        value={snagPriority}
                        onChange={(e) => setSnagPriority(e.target.value as (typeof SNAG_PRIORITIES)[number])}
                      >
                        {SNAG_PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="snag-desc">Details</Label>
                    <Textarea
                      id="snag-desc"
                      rows={2}
                      value={snagDesc}
                      onChange={(e) => setSnagDesc(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="snag-before">Before photo (WebP compressed)</Label>
                    <Input
                      id="snag-before"
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadSnagPhoto(f, 'before');
                      }}
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={busy}>
                    <Plus className="mr-1.5 h-4 w-4" /> Log Snag
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>
                Snag Register {focusedSnag ? `(Focused #${focusedSnag.snag_number})` : ''}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {snags.length === 0 ? (
                <p className="text-sm text-muted-foreground">No snags logged yet.</p>
              ) : (
                snags.map((snag) => (
                  <div
                    key={snag.id}
                    className={`flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${
                      focusedSnag?.id === snag.id ? 'border-[#D9232A] bg-red-50/40 dark:bg-red-950/10' : 'border-border'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm">#{snag.snag_number}</span>
                        <span className="font-medium text-sm">{snag.title}</span>
                        <Badge variant="outline">{snag.category}</Badge>
                        <Badge variant={snag.priority === 'Critical' || snag.priority === 'High' ? 'warning' : 'neutral'}>
                          {snag.priority}
                        </Badge>
                        <Badge
                          variant={
                            snag.status === 'Verified' ? 'success' : snag.status === 'Fixed' ? 'warning' : 'default'
                          }
                        >
                          {snag.status}
                        </Badge>
                      </div>
                      {snag.description && <p className="text-xs text-muted-foreground">{snag.description}</p>}
                      {snag.pin_x !== null && snag.pin_y !== null && (
                        <p className="text-xs text-muted-foreground">
                          Pin: ({Math.round(Number(snag.pin_x) * 100)}%, {Math.round(Number(snag.pin_y) * 100)}%)
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted">
                        <Camera className="h-3.5 w-3.5" />
                        After Photo
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadSnagPhoto(f, 'after', snag.id);
                          }}
                        />
                      </label>
                      {snag.status === 'Open' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleUpdateSnagStatus(snag.id, 'Fixed')}
                        >
                          Mark Fixed
                        </Button>
                      )}
                      {canVerifyOrAnswer && snag.status !== 'Verified' && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleUpdateSnagStatus(snag.id, 'Verified')}
                        >
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Verify
                        </Button>
                      )}
                      {canVerifyOrAnswer && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Archive snag #${snag.snag_number}`}
                          className="text-muted-foreground hover:text-primary"
                          onClick={async () => {
                            const { error } = await supabase
                              .from('snags')
                              .update({ archived_at: new Date().toISOString() })
                              .eq('id', snag.id);
                            if (error) {
                              toast.error(humanizeDbError(error));
                              return;
                            }
                            void queryClient.invalidateQueries({ queryKey: ['snags', projectId] });
                            toast(`Archived Snag #${snag.snag_number}`, {
                              duration: 10_000,
                              action: {
                                label: 'Undo',
                                onClick: async () => {
                                  await supabase.from('snags').update({ archived_at: null }).eq('id', snag.id);
                                  void queryClient.invalidateQueries({ queryKey: ['snags', projectId] });
                                },
                              },
                            });
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'rfis' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Requests for Information (RFIs)</CardTitle>
              <CardDescription>Designers/Managers can answer RFIs and escalate to a Draft Change Order.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={(e) => void handleCreateRfi(e)} className="space-y-2.5 rounded-lg border border-border p-3">
                <Input
                  value={rfiSubject}
                  onChange={(e) => setRfiSubject(e.target.value)}
                  placeholder="RFI Subject (e.g. Ceiling drop height at HVAC duct)"
                />
                <Textarea
                  rows={2}
                  value={rfiQuestion}
                  onChange={(e) => setRfiQuestion(e.target.value)}
                  placeholder="Describe site clash or clarification needed..."
                />
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={rfiCostImpact}
                      onChange={(e) => setRfiCostImpact(e.target.checked)}
                    />
                    Cost impact
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={rfiTimeImpact}
                      onChange={(e) => setRfiTimeImpact(e.target.checked)}
                    />
                    Time impact
                  </label>
                  <Button type="submit" size="sm" className="ml-auto">
                    <MessageSquare className="mr-1.5 h-3.5 w-3.5" /> Raise RFI
                  </Button>
                </div>
              </form>

              <div className="space-y-2.5">
                {rfis.map((rfi) => (
                  <div key={rfi.id} className="rounded-lg border border-border p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-sm">
                        {rfi.rfi_number}: {rfi.subject}
                      </span>
                      <Badge variant={rfi.status === 'Answered' ? 'success' : 'warning'}>{rfi.status}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{rfi.question}</p>
                    {rfi.answer && (
                      <p className="rounded bg-muted/60 p-2 text-xs text-foreground">
                        <strong>Answer:</strong> {rfi.answer}
                      </p>
                    )}
                    {canVerifyOrAnswer && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {rfi.status === 'Open' && (
                          <>
                            <Input
                              value={rfiAnswerDraft[rfi.id] ?? ''}
                              onChange={(e) => setRfiAnswerDraft((p) => ({ ...p, [rfi.id]: e.target.value }))}
                              placeholder="Write technical resolution..."
                              className="h-9 flex-1"
                            />
                            <Button type="button" size="sm" variant="outline" onClick={() => void handleAnswerRfi(rfi.id)}>
                              Answer
                            </Button>
                          </>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          disabled={Boolean(rfi.change_order_id)}
                          onClick={() => void handleRfiToChangeOrder(rfi.id)}
                        >
                          {rfi.change_order_id ? 'Change Order Linked' : 'Raise Change Order'}
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Shop Drawings &amp; Submittals</CardTitle>
              <CardDescription>Approving a submittal auto-syncs the linked Board Selection status.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={(e) => void handleCreateSubmittal(e)} className="space-y-2.5 rounded-lg border border-border p-3">
                <Input
                  value={subTitle}
                  onChange={(e) => setSubTitle(e.target.value)}
                  placeholder="Submittal title (e.g. Veneer sample — Smoked Oak)"
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    value={subSpec}
                    onChange={(e) => setSubSpec(e.target.value)}
                    placeholder="Spec section (e.g. Joinery)"
                  />
                  <Select value={subSelectionId} onChange={(e) => setSubSelectionId(e.target.value)}>
                    <option value="">Link Board Selection (optional)</option>
                    {(selectionsQuery.data ?? []).map((sel) => (
                      <option key={sel.id} value={sel.id}>
                        {sel.notes || sel.id.slice(0, 8)} ({sel.status})
                      </option>
                    ))}
                  </Select>
                </div>
                <Button type="submit" size="sm">
                  Submit for Review
                </Button>
              </form>

              <div className="space-y-2.5">
                {submittals.map((sub) => (
                  <div key={sub.id} className="rounded-lg border border-border p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-sm">
                        {sub.submittal_number}: {sub.title}
                      </span>
                      <Badge
                        variant={
                          sub.status === 'Approved' ? 'success' : sub.status === 'Revise' ? 'warning' : 'neutral'
                        }
                      >
                        {sub.status}
                      </Badge>
                    </div>
                    {canVerifyOrAnswer && sub.status !== 'Approved' && (
                      <div className="flex gap-2">
                        <Button type="button" size="sm" onClick={() => void handleReviewSubmittal(sub.id, 'Approved')}>
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleReviewSubmittal(sub.id, 'Revise')}
                        >
                          Request Revise
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'inspections' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Site Inspections</CardTitle>
              <CardDescription>Any check marked Fail automatically generates an Open Snag.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={(e) => void handleCreateInspection(e)} className="space-y-3 rounded-lg border border-border p-3">
                <Input
                  value={inspTitle}
                  onChange={(e) => setInspTitle(e.target.value)}
                  placeholder="Inspection title (e.g. Waterproofing & Wet Area Sign-off)"
                />
                {checkItems.map((item, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-3">
                    <Input
                      className="sm:col-span-2"
                      value={item.label}
                      onChange={(e) =>
                        setCheckItems((prev) => prev.map((c, i) => (i === idx ? { ...c, label: e.target.value } : c)))
                      }
                    />
                    <Select
                      value={item.result}
                      onChange={(e) =>
                        setCheckItems((prev) =>
                          prev.map((c, i) =>
                            i === idx ? { ...c, result: e.target.value as 'Pass' | 'Fail' | 'N/A' } : c
                          )
                        )
                      }
                    >
                      <option value="Pass">Pass</option>
                      <option value="Fail">Fail</option>
                      <option value="N/A">N/A</option>
                    </Select>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCheckItems((p) => [...p, { label: '', result: 'Pass', notes: '' }])}
                  >
                    + Add check
                  </Button>
                  <Input
                    className="flex-1 min-w-[160px]"
                    value={inspSignedBy}
                    onChange={(e) => setInspSignedBy(e.target.value)}
                    placeholder="Signed by full name"
                  />
                  <Button type="submit" size="sm">
                    <ClipboardCheck className="mr-1.5 h-3.5 w-3.5" /> Complete
                  </Button>
                </div>
              </form>

              <div className="space-y-2">
                {inspections.map((insp) => (
                  <div key={insp.id} className="rounded-lg border border-border p-3 text-sm space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{insp.title}</span>
                      <Badge variant="outline">
                        {insp.signed_by_name ? `Signed: ${insp.signed_by_name}` : 'Unsigned'}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Checks: {insp.inspection_results?.length ?? 0} · Failed:{' '}
                      {(insp.inspection_results ?? []).filter((r) => r.result === 'Fail').length}
                    </p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Meeting Minutes &amp; Action Items</CardTitle>
              <CardDescription>Action items automatically create tasks on the project Schedule.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={(e) => void handleCreateMinutes(e)} className="space-y-2.5 rounded-lg border border-border p-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    value={meetTitle}
                    onChange={(e) => setMeetTitle(e.target.value)}
                    placeholder="Meeting title (e.g. Weekly Site Walk)"
                  />
                  <Input type="date" value={meetDate} onChange={(e) => setMeetDate(e.target.value)} />
                </div>
                <Input
                  value={meetAttendees}
                  onChange={(e) => setMeetAttendees(e.target.value)}
                  placeholder="Attendees (Designer, Site Engineer, Carpentry Lead)"
                />
                <Textarea
                  rows={2}
                  value={meetSummary}
                  onChange={(e) => setMeetSummary(e.target.value)}
                  placeholder="Decisions & notes..."
                />
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input
                    className="sm:col-span-2"
                    value={actionDesc}
                    onChange={(e) => setActionDesc(e.target.value)}
                    placeholder="Optional action item -> auto-creates Task"
                  />
                  <Input type="date" value={actionDue} onChange={(e) => setActionDue(e.target.value)} />
                </div>
                <Button type="submit" size="sm">
                  Save Minutes
                </Button>
              </form>

              <div className="space-y-2">
                {minutes.map((m) => (
                  <div key={m.id} className="rounded-lg border border-border p-3 text-sm space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{m.title}</span>
                      <span className="text-xs text-muted-foreground">{m.meeting_date}</span>
                    </div>
                    {m.summary && <p className="text-xs text-muted-foreground">{m.summary}</p>}
                    <p className="text-xs text-muted-foreground">
                      Action items: {m.action_items?.length ?? 0}
                    </p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'stock' && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Log GRN (Material Receipt)</CardTitle>
                <CardDescription>Quantities only — accepted qty automatically enters site stock.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={(e) => void handleLogGrn(e)} className="space-y-2.5">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      value={grnSupplier}
                      onChange={(e) => setGrnSupplier(e.target.value)}
                      placeholder="Supplier / Vendor"
                    />
                    <Input
                      value={grnChallan}
                      onChange={(e) => setGrnChallan(e.target.value)}
                      placeholder="Challan / Waybill #"
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <Input
                      className="sm:col-span-2"
                      value={grnItem}
                      onChange={(e) => setGrnItem(e.target.value)}
                      placeholder="Material name *"
                    />
                    <Input value={grnUnit} onChange={(e) => setGrnUnit(e.target.value)} placeholder="Unit" />
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={grnReceived}
                      onChange={(e) => setGrnReceived(e.target.value)}
                      placeholder="Rcvd"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Label htmlFor="grn-damaged" className="text-xs">
                      Damaged qty
                    </Label>
                    <Input
                      id="grn-damaged"
                      type="number"
                      min="0"
                      step="0.01"
                      value={grnDamaged}
                      onChange={(e) => setGrnDamaged(e.target.value)}
                      className="w-24"
                    />
                    <Button type="submit" size="sm" className="ml-auto">
                      <PackageCheck className="mr-1.5 h-3.5 w-3.5" /> Record GRN
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Issue Material from Site Stock</CardTitle>
                <CardDescription>Track material consumption by room or trade crew.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={(e) => void handleIssueStock(e)} className="space-y-2.5">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Input
                      className="sm:col-span-2"
                      value={issueItem}
                      onChange={(e) => setIssueItem(e.target.value)}
                      placeholder="Item name (matches stock ledger)"
                    />
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={issueQty}
                      onChange={(e) => setIssueQty(e.target.value)}
                      placeholder="Qty"
                    />
                  </div>
                  <div className="flex gap-2">
                    <Input
                      value={issueTo}
                      onChange={(e) => setIssueTo(e.target.value)}
                      placeholder="Issued to (e.g. Tiling team — Master Bath)"
                    />
                    <Button type="submit" size="sm" variant="outline">
                      Issue
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Site Stock On-Hand Ledger ({stockRows.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {stockRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No stock movements recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="py-2 pr-3">Material</th>
                        <th className="py-2 pr-3">Unit</th>
                        <th className="py-2 pr-3 text-right">Received</th>
                        <th className="py-2 pr-3 text-right">Issued</th>
                        <th className="py-2 text-right">On Hand</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border tabular-nums">
                      {stockRows.map((row) => (
                        <tr key={row.item_key}>
                          <td className="py-2 pr-3 font-medium">{row.item_name}</td>
                          <td className="py-2 pr-3 text-muted-foreground">{row.unit}</td>
                          <td className="py-2 pr-3 text-right">{row.total_in}</td>
                          <td className="py-2 pr-3 text-right">{row.total_out}</td>
                          <td className="py-2 text-right font-semibold">{row.on_hand_qty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'safety' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Log Toolbox Talk / Safety Event</CardTitle>
              <CardDescription>Daily safety compliance, near-misses, and corrective actions.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleCreateSafety(e)} className="space-y-2.5">
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input type="date" value={safetyDate} onChange={(e) => setSafetyDate(e.target.value)} />
                  <Select
                    value={safetyKind}
                    onChange={(e) =>
                      setSafetyKind(
                        e.target.value as
                          | 'Toolbox Talk'
                          | 'Near Miss'
                          | 'Minor Injury'
                          | 'Hazard'
                          | 'PPE Non-Compliance'
                      )
                    }
                  >
                    <option value="Toolbox Talk">Toolbox Talk</option>
                    <option value="Near Miss">Near Miss</option>
                    <option value="Minor Injury">Minor Injury</option>
                    <option value="Hazard">Hazard</option>
                    <option value="PPE Non-Compliance">PPE Non-Compliance</option>
                  </Select>
                  <Select
                    value={safetySeverity}
                    onChange={(e) => setSafetySeverity(e.target.value as 'Low' | 'Medium' | 'High')}
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                  </Select>
                </div>
                <Textarea
                  rows={2}
                  value={safetyDesc}
                  onChange={(e) => setSafetyDesc(e.target.value)}
                  placeholder="Describe briefing topic, hazard, or incident..."
                />
                <Input
                  value={safetyAction}
                  onChange={(e) => setSafetyAction(e.target.value)}
                  placeholder="Corrective action taken"
                />
                <Button type="submit" size="sm">
                  <HardHat className="mr-1.5 h-3.5 w-3.5" /> Record Entry
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Site Safety Log ({safetyRows.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {safetyRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No safety logs recorded yet.</p>
              ) : (
                safetyRows.map((entry) => (
                  <div key={entry.id} className="rounded-lg border border-border p-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-medium text-sm">
                        {entry.severity === 'High' ? (
                          <AlertTriangle className="h-4 w-4 text-[#D9232A]" />
                        ) : (
                          <ShieldAlert className="h-4 w-4 text-muted-foreground" />
                        )}
                        {entry.kind}
                      </span>
                      <div className="flex items-center gap-2">
                        <Badge variant={entry.severity === 'High' ? 'warning' : 'neutral'}>
                          {entry.severity}
                        </Badge>
                        <span className="text-xs text-muted-foreground">{entry.incident_date}</span>
                      </div>
                    </div>
                    <p className="text-xs text-foreground">{entry.description}</p>
                    {entry.corrective_action && (
                      <p className="text-xs text-muted-foreground">Action: {entry.corrective_action}</p>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
