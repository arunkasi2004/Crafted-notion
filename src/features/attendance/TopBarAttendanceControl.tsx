import { lazy, Suspense, useEffect, useState } from 'react';
import { Clock, LogIn, LogOut, MapPin, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/features/auth/authContext';
import { useProjects } from '@/features/projects/hooks';
import { DEFAULT_SETTINGS, useSettings } from '@/features/settings/hooks';
import {
  formatDurationTimer,
  getRememberedWorkLocation,
  useCheckIn,
  useCheckOut,
  useMyOpenAttendance,
  type WorkMode,
} from './hooks';

const AttendanceReportModal = lazy(() =>
  import('./AttendanceReportModal').then((m) => ({ default: m.AttendanceReportModal }))
);

function formatClockHHMM(iso: string, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: tz,
    }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}

export function TopBarAttendanceControl({ compact = false }: { compact?: boolean }) {
  const { profile } = useAuth();
  const isAdmin =
    profile?.role === 'owner' || profile?.role === 'manager' || profile?.role === 'hr';
  const { data: settings } = useSettings();
  const tz = settings?.timezone ?? DEFAULT_SETTINGS.timezone;

  const { data: openRow } = useMyOpenAttendance();
  const { data: projects = [] } = useProjects('');
  const checkIn = useCheckIn();
  const checkOut = useCheckOut();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [checkInModalOpen, setCheckInModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [workMode, setWorkMode] = useState<WorkMode>(() => getRememberedWorkLocation().mode);
  const [projectId, setProjectId] = useState(() => getRememberedWorkLocation().projectId);

  useEffect(() => {
    if (!openRow) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [openRow]);

  const handleConfirmCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    await checkIn.mutateAsync({
      workMode,
      projectId: workMode === 'Project site' && projectId ? projectId : null,
    });
    setCheckInModalOpen(false);
  };

  return (
    <>
      {openRow ? (
        <div
          className={
            compact
              ? 'flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-1.5'
              : 'flex items-center gap-1.5 rounded-full border border-border bg-card pl-3 pr-1 py-1'
          }
        >
          <button
            type="button"
            onClick={() => setReportModalOpen(true)}
            className="flex min-w-0 items-center gap-2 text-left text-xs sm:text-sm font-medium text-foreground hover:text-primary"
            title="View attendance & who is in"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
            <span className="truncate tabular-nums">
              {formatClockHHMM(openRow.check_in_at, tz)} ·{' '}
              <strong>{formatDurationTimer(openRow.check_in_at, nowMs)}</strong>
            </span>
            <span className="hidden xl:inline text-xs text-muted-foreground">
              ({openRow.work_mode})
            </span>
          </button>

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={checkOut.isPending}
            onClick={() => void checkOut.mutateAsync(null)}
            className="min-h-[36px] shrink-0 px-3 text-xs sm:text-sm"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Check out</span>
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setCheckInModalOpen(true)}
            className="bg-card px-3 text-xs sm:text-sm"
          >
            <LogIn className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
            <span>Check in</span>
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={isAdmin ? 'Who is in & attendance log' : 'My attendance log'}
            title={isAdmin ? 'Who is in & attendance' : 'My attendance'}
            onClick={() => setReportModalOpen(true)}
            className="hidden sm:inline-flex"
          >
            {isAdmin ? (
              <Users className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Clock className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
        </div>
      )}

      <Modal
        open={checkInModalOpen}
        onClose={() => setCheckInModalOpen(false)}
        title="Start workday check-in"
        description="Server time is recorded automatically (offline edits sync when back online)."
      >
        <form onSubmit={handleConfirmCheckIn} className="space-y-4">
          <div>
            <Label htmlFor="att-loc">Where are you working?</Label>
            <Select
              id="att-loc"
              value={workMode}
              onChange={(e) => setWorkMode(e.target.value as WorkMode)}
            >
              <option value="Office">Office</option>
              <option value="Project site">Project site</option>
              <option value="Client meeting">Client meeting</option>
            </Select>
          </div>

          {workMode === 'Project site' && projects.length > 0 && (
            <div>
              <Label htmlFor="att-proj">Project site (optional)</Label>
              <Select
                id="att-proj"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                <option value="">General site visit</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span>Location coordinates are saved only if browser permission is allowed.</span>
          </p>

          <div className="flex items-center justify-between gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setCheckInModalOpen(false);
                setReportModalOpen(true);
              }}
            >
              {isAdmin ? "Who's in & log" : 'My attendance'}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setCheckInModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={checkIn.isPending}>
                <LogIn className="h-4 w-4" />
                <span>{checkIn.isPending ? 'Checking in…' : 'Check in now'}</span>
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {reportModalOpen && (
        <Suspense fallback={null}>
          <AttendanceReportModal
            open={reportModalOpen}
            onClose={() => setReportModalOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}
