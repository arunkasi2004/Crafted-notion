import { useState } from 'react';
import { Clock, Download, Edit3, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/features/auth/authContext';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import { downloadCsvFile } from '@/lib/csv';
import { formatDateTimeToSecond } from '@/lib/format';
import {
  formatDurationTimer,
  useAttendanceHistory,
  useEditAttendance,
  type AttendanceRow,
  type WorkMode,
} from './hooks';

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AttendanceReportModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const isAdmin =
    profile?.role === 'owner' || profile?.role === 'manager' || profile?.role === 'hr';
  const { data: settings } = useSettings();
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;

  const [tab, setTab] = useState<'active' | 'history'>(isAdmin ? 'active' : 'history');
  const { data: rows = [], isLoading } = useAttendanceHistory(14);
  const editAttendance = useEditAttendance();

  const [editing, setEditing] = useState<AttendanceRow | null>(null);
  const [editIn, setEditIn] = useState('');
  const [editOut, setEditOut] = useState('');
  const [editMode, setEditMode] = useState<WorkMode>('Office');

  const activeNow = rows.filter((r) => !r.check_out_at);

  const openEditor = (row: AttendanceRow) => {
    setEditing(row);
    setEditIn(toLocalInput(row.check_in_at));
    setEditOut(toLocalInput(row.check_out_at));
    setEditMode(row.work_mode);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editIn) return;
    await editAttendance.mutateAsync({
      id: editing.id,
      checkInAt: editIn,
      checkOutAt: editOut || null,
      workMode: editMode,
    });
    setEditing(null);
  };

  const handleExportCsv = () => {
    downloadCsvFile(
      `crafted-notion-attendance-${new Date().toISOString().slice(0, 10)}`,
      ['Member', 'Role', 'Location', 'Project', 'Check-in', 'Check-out', 'Duration (min)', 'Auto-closed'],
      rows.map((r) => [
        r.profiles?.full_name ?? 'Member',
        r.profiles?.role ?? '',
        r.work_mode,
        r.projects?.name ?? '',
        formatDateTimeToSecond(r.check_in_at, tz),
        r.check_out_at ? formatDateTimeToSecond(r.check_out_at, tz) : 'Active',
        r.duration_minutes ?? '',
        r.auto_closed ? 'Yes' : 'No',
      ])
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isAdmin ? 'Studio Attendance & Who Is In' : 'My Attendance History'}
      description="Server timestamps in studio time zone (14-day log)."
      maxWidthClassName="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {isAdmin ? (
            <div className="inline-flex items-center gap-1 rounded-full border border-border bg-card p-1">
              <Button
                type="button"
                size="sm"
                variant={tab === 'active' ? 'default' : 'ghost'}
                onClick={() => setTab('active')}
              >
                <Users className="h-4 w-4" />
                <span>Who is in ({activeNow.length})</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={tab === 'history' ? 'default' : 'ghost'}
                onClick={() => setTab('history')}
              >
                <Clock className="h-4 w-4" />
                <span>14d Log ({rows.length})</span>
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Showing your own check-in history.</p>
          )}

          <Button type="button" size="sm" variant="outline" onClick={handleExportCsv}>
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </Button>
        </div>

        {editing && isAdmin && (
          <form
            onSubmit={handleSaveEdit}
            className="rounded-xl border border-primary/40 bg-accent/35 p-4 space-y-3"
          >
            <p className="text-sm font-semibold">
              Edit timestamps for {editing.profiles?.full_name ?? 'Member'} (audited)
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label htmlFor="att-in" className="text-xs">
                  Check-in
                </Label>
                <Input
                  id="att-in"
                  type="datetime-local"
                  value={editIn}
                  onChange={(e) => setEditIn(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="att-out" className="text-xs">
                  Check-out
                </Label>
                <Input
                  id="att-out"
                  type="datetime-local"
                  value={editOut}
                  onChange={(e) => setEditOut(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="att-mode" className="text-xs">
                  Work location
                </Label>
                <Select
                  id="att-mode"
                  value={editMode}
                  onChange={(e) => setEditMode(e.target.value as WorkMode)}
                >
                  <option value="Office">Office</option>
                  <option value="Project site">Project site</option>
                  <option value="Client meeting">Client meeting</option>
                </Select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={editAttendance.isPending}>
                Save times
              </Button>
            </div>
          </form>
        )}

        {isLoading ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Loading attendance…</p>
        ) : (tab === 'active' && isAdmin ? activeNow : rows).length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            {tab === 'active' && isAdmin
              ? 'Nobody is currently checked in.'
              : 'No attendance records in the last 14 days.'}
          </p>
        ) : (
          <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
            {(tab === 'active' && isAdmin ? activeNow : rows).map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3.5 text-sm"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">
                      {row.profiles?.full_name ?? 'Studio Member'}
                    </span>
                    <Badge variant="outline">{row.work_mode}</Badge>
                    {row.projects?.name && <Badge variant="neutral">{row.projects.name}</Badge>}
                    {row.auto_closed && <Badge variant="warning">Auto-closed</Badge>}
                    {!row.check_out_at && <Badge variant="success">Checked in</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    In: {formatDateTimeToSecond(row.check_in_at, tz)} · Out:{' '}
                    {row.check_out_at ? formatDateTimeToSecond(row.check_out_at, tz) : 'Active'} ·{' '}
                    Duration:{' '}
                    {row.duration_minutes != null
                      ? `${Math.floor(row.duration_minutes / 60)}h ${row.duration_minutes % 60}m`
                      : formatDurationTimer(row.check_in_at, Date.now())}
                  </p>
                </div>

                {isAdmin && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => openEditor(row)}
                  >
                    <Edit3 className="h-4 w-4" />
                    <span>Edit</span>
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
