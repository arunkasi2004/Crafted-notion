import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import FullCalendar from '@fullcalendar/react';
import monarchThemePlugin from '@fullcalendar/react/themes/monarch';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import timeGridPlugin from '@fullcalendar/react/timegrid';
import interactionPlugin from '@fullcalendar/react/interaction';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/monarch/theme.css';
import '@fullcalendar/react/themes/monarch/palettes/red.css';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { useProjects } from '@/features/projects/hooks';
import { useTeamProfiles } from '@/features/settings/hooks';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { useProjectTasks } from './hooks';

interface ScheduleCalendarProps {
  projectId?: string;
}

export function ScheduleCalendar({ projectId }: ScheduleCalendarProps) {
  const navigate = useNavigate();
  const [filterDesigner, setFilterDesigner] = useState('');
  const [filterProject, setFilterProject] = useState(projectId ?? '');
  const isNarrowScreen =
    typeof window !== 'undefined' ? window.innerWidth < 640 : false;

  const { data: team = [] } = useTeamProfiles();
  const { data: projects = [] } = useProjects('');
  const { data: tasks = [] } = useProjectTasks(projectId);

  const { data: visits = [] } = useQuery({
    queryKey: ['calendar_visits', projectId ?? 'all'],
    queryFn: async () => {
      let q = supabase
        .from('site_visits')
        .select('id, project_id, address, scheduled_at, status, attendees')
        .is('archived_at', null);
      if (projectId) q = q.eq('project_id', projectId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        project_id: string | null;
        address: string | null;
        scheduled_at: string;
        status: string;
        attendees: string[];
      }>;
    },
    enabled: isSupabaseConfigured,
  });

  const events = useMemo(() => {
    const activeProjectFilter = projectId ?? filterProject;

    const visitEvents = visits
      .filter((v) => {
        if (activeProjectFilter && v.project_id !== activeProjectFilter) return false;
        if (filterDesigner && !v.attendees?.includes(filterDesigner)) return false;
        return true;
      })
      .map((v) => ({
        id: `visit-${v.id}`,
        title: `Visit · ${v.address || 'Site Visit'} (${v.status})`,
        start: v.scheduled_at,
        backgroundColor: '#111111',
        borderColor: '#111111',
        textColor: '#FFFFFF',
        extendedProps: { href: `/visits/${v.id}` },
      }));

    const taskEvents = tasks
      .filter((t) => {
        if (!t.scheduled_start && !t.due_at) return false;
        if (activeProjectFilter && t.project_id !== activeProjectFilter) return false;
        if (filterDesigner && t.assignee_profile_id !== filterDesigner) return false;
        return true;
      })
      .map((t) => {
        const isInstall = t.kind === 'install';
        const isMeeting = t.kind === 'meeting';
        return {
          id: `task-${t.id}`,
          title: `${isInstall ? 'Install' : isMeeting ? 'Meeting' : 'Task'} · ${t.title}`,
          start: t.scheduled_start ?? t.due_at!,
          end: t.scheduled_end ?? undefined,
          backgroundColor: isInstall ? '#D9232A' : isMeeting ? '#404040' : '#F4F4F5',
          borderColor: isInstall ? '#D9232A' : isMeeting ? '#404040' : '#D4D4D8',
          textColor: isInstall || isMeeting ? '#FFFFFF' : '#111111',
          extendedProps: { href: t.project_id ? `/projects/${t.project_id}` : `/tasks?task=${t.id}` },
        };
      });

    return [...visitEvents, ...taskEvents];
  }, [visits, tasks, projectId, filterProject, filterDesigner]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!projectId ? (
          <div className="flex flex-wrap items-center gap-3">
            <Select
              aria-label="Filter calendar by designer"
              className="w-52"
              value={filterDesigner}
              onChange={(e) => setFilterDesigner(e.target.value)}
            >
              <option value="">All team members</option>
              {team
                .filter((m) => m.active)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                  </option>
                ))}
            </Select>

            <Select
              aria-label="Filter calendar by project"
              className="w-56"
              value={filterProject}
              onChange={(e) => setFilterProject(e.target.value)}
            >
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
        ) : (
          <div />
        )}

        {/* Studio Desk Legend & Count */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 font-medium text-foreground">
            <span className="h-2.5 w-2.5 rounded-full bg-foreground" aria-hidden="true" />
            Site visit
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 font-medium text-foreground">
            <span className="h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />
            Install
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 font-medium text-foreground">
            <span className="h-2.5 w-2.5 rounded-full bg-muted-foreground/45" aria-hidden="true" />
            Task / Meeting
          </span>
          <Badge variant="neutral">{events.length} scheduled</Badge>
        </div>
      </div>

      {events.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-secondary/25 py-10 text-center">
          <CalendarDays className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
          <p className="text-base font-medium text-foreground">Nothing scheduled for this filter yet.</p>
          <p className="text-sm text-muted-foreground">
            Book a site visit on a lead or add dated tasks on a project to see them here.
          </p>
        </div>
      ) : null}

      <div className="cn-calendar overflow-hidden rounded-xl bg-card shadow-[0_1px_2px_rgba(17,17,17,0.03)]">
        <FullCalendar
          plugins={[monarchThemePlugin, dayGridPlugin, timeGridPlugin, interactionPlugin]}
          initialView={isNarrowScreen ? 'timeGridDay' : 'dayGridMonth'}
          headerToolbar={{
            left: 'prev,next today',
            center: 'title',
            right: 'dayGridMonth,timeGridWeek,timeGridDay',
          }}
          dayMaxEvents={3}
          nowIndicator
          scrollTime="09:00:00"
          height="auto"
          events={events}
          eventClick={(info) => {
            const href = info.event.extendedProps?.href as string | undefined;
            if (href) navigate(href);
          }}
        />
      </div>
    </div>
  );
}
