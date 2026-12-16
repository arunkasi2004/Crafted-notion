import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import timeGridPlugin from '@fullcalendar/react/timegrid';
import interactionPlugin from '@fullcalendar/react/interaction';
import { useQuery } from '@tanstack/react-query';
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
        title: `Visit: ${v.address || 'Site Visit'} (${v.status})`,
        start: v.scheduled_at,
        backgroundColor: '#111111',
        borderColor: '#111111',
        extendedProps: { href: `/visits/${v.id}` },
      }));

    const taskEvents = tasks
      .filter((t) => {
        if (!t.scheduled_start && !t.due_at) return false;
        if (activeProjectFilter && t.project_id !== activeProjectFilter) return false;
        if (filterDesigner && t.assignee_profile_id !== filterDesigner) return false;
        return true;
      })
      .map((t) => ({
        id: `task-${t.id}`,
        title: `${t.kind === 'install' ? 'Install' : t.kind === 'meeting' ? 'Meeting' : 'Task'}: ${t.title}`,
        start: t.scheduled_start ?? t.due_at!,
        end: t.scheduled_end ?? undefined,
        backgroundColor: t.kind === 'install' ? '#D9232A' : '#525252',
        borderColor: t.kind === 'install' ? '#D9232A' : '#525252',
        extendedProps: { href: `/projects/${t.project_id}` },
      }));

    return [...visitEvents, ...taskEvents];
  }, [visits, tasks, projectId, filterProject, filterDesigner]);

  return (
    <div className="space-y-4">
      {!projectId && (
        <div className="flex flex-wrap gap-3">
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
      )}

      <div className="rounded-lg border border-border bg-card p-3">
        <FullCalendar
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          initialView="dayGridMonth"
          headerToolbar={{
            left: 'prev,next today',
            center: 'title',
            right: 'dayGridMonth,timeGridWeek,timeGridDay',
          }}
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
