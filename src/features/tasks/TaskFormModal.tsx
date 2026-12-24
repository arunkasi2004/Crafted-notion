import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { useProjects } from '@/features/projects/hooks';
import { useContractors } from '@/features/schedule/hooks';
import {
  TASK_KINDS,
  TASK_PRIORITIES,
  taskFormSchema,
  type TaskChecklistItem,
  type TaskFormInput,
  type TaskKind,
  type TaskPriority,
  type TaskRow,
} from '@/features/schedule/schemas';
import { useTeamProfiles } from '@/features/settings/hooks';
import type { RoomRow } from '@/features/visits/schemas';
import { isSupabaseConfigured } from '@/lib/env';
import { formatRoleLabel, supabase } from '@/lib/supabase';

interface TaskFormModalProps {
  open: boolean;
  onClose: () => void;
  editingTask?: TaskRow | null;
  lockedProjectId?: string;
  lockedProjectRooms?: RoomRow[];
  defaultAssigneeId?: string;
  defaultStatus?: import('@/features/schedule/schemas').TaskStatus;
  onSaved?: (assigneeProfileId: string | null) => void;
}

export function TaskFormModal({
  open,
  onClose,
  editingTask,
  lockedProjectId,
  lockedProjectRooms,
  defaultAssigneeId,
  defaultStatus = 'To do',
  onSaved,
}: TaskFormModalProps) {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const { data: team = [] } = useTeamProfiles();
  const { data: contractors = [] } = useContractors();
  const { data: projects = [] } = useProjects('');

  const [checklist, setChecklist] = useState<TaskChecklistItem[]>([]);
  const [newSubtask, setNewSubtask] = useState('');
  const [addToProjectMembers, setAddToProjectMembers] = useState(true);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<TaskFormInput>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: {
      title: '',
      kind: 'task',
      priority: 'Medium',
      project_id: lockedProjectId ?? '',
      room_id: '',
      assignee_profile_id: defaultAssigneeId ?? '',
      contractor_id: '',
      due_at: '',
      description: '',
    },
  });

  const watchedKind = watch('kind') ?? 'task';
  const watchedPriority = watch('priority') ?? 'Medium';
  const watchedProjectId = lockedProjectId ?? watch('project_id') ?? '';
  const watchedRoomId = watch('room_id') ?? '';
  const watchedAssigneeId = watch('assignee_profile_id') ?? '';
  const watchedContractorId = watch('contractor_id') ?? '';

  const { data: fetchedRooms = [] } = useQuery({
    queryKey: ['rooms', 'project', watchedProjectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rooms')
        .select('*')
        .eq('project_id', watchedProjectId)
        .is('archived_at', null)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as RoomRow[];
    },
    enabled: Boolean(
      open && watchedProjectId && !lockedProjectRooms && isSupabaseConfigured
    ),
  });

  const rooms = lockedProjectRooms ?? (watchedProjectId ? fetchedRooms : []);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === watchedProjectId) ?? null,
    [projects, watchedProjectId]
  );

  const assigneeAlreadyInProject = useMemo(() => {
    if (!selectedProject || !watchedAssigneeId) return true;
    return (
      selectedProject.owner_id === watchedAssigneeId ||
      (selectedProject.member_ids ?? []).includes(watchedAssigneeId)
    );
  }, [selectedProject, watchedAssigneeId]);

  const canAddProjectMember = Boolean(
    selectedProject &&
      watchedAssigneeId &&
      !assigneeAlreadyInProject &&
      profile?.role !== 'site_engineer' &&
      (profile?.role === 'owner' ||
        profile?.role === 'manager' ||
        selectedProject.owner_id === user?.id)
  );

  const wasOpenRef = useRef(false);
  const lastEditIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      lastEditIdRef.current = null;
      return;
    }

    const editId = editingTask?.id ?? null;
    if (wasOpenRef.current && lastEditIdRef.current === editId) {
      return;
    }
    wasOpenRef.current = true;
    lastEditIdRef.current = editId;

    if (editingTask) {
      reset({
        title: editingTask.title,
        kind: editingTask.kind,
        priority: editingTask.priority ?? 'Medium',
        project_id: lockedProjectId ?? editingTask.project_id ?? '',
        room_id: editingTask.room_id ?? '',
        assignee_profile_id: editingTask.assignee_profile_id ?? '',
        contractor_id: editingTask.contractor_id ?? '',
        due_at: editingTask.due_at
          ? new Date(editingTask.due_at).toISOString().slice(0, 16)
          : '',
        description: editingTask.description ?? '',
      });
      setChecklist(Array.isArray(editingTask.checklist) ? editingTask.checklist : []);
    } else {
      reset({
        title: '',
        kind: 'task',
        priority: 'Medium',
        project_id: lockedProjectId ?? '',
        room_id: '',
        assignee_profile_id: defaultAssigneeId ?? '',
        contractor_id: '',
        due_at: '',
        description: '',
      });
      setChecklist([]);
    }
    setNewSubtask('');
    setAddToProjectMembers(true);
  }, [open, editingTask, lockedProjectId, defaultAssigneeId, reset]);

  const addChecklistItem = () => {
    const label = newSubtask.trim();
    if (!label) return;
    setChecklist((prev) => [
      ...prev,
      {
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${prev.length}`,
        label,
        done: false,
      },
    ]);
    setNewSubtask('');
  };

  const handleSave = async (values: TaskFormInput) => {
    try {
      const projectId = (lockedProjectId ?? values.project_id) || null;
      const dueIso = values.due_at ? new Date(values.due_at).toISOString() : null;
      const assigneeId = values.assignee_profile_id || null;
      const payload = {
        project_id: projectId,
        room_id: projectId ? values.room_id || null : null,
        title: values.title.trim(),
        kind: values.kind,
        priority: values.priority,
        assignee_profile_id: assigneeId,
        contractor_id: values.contractor_id || null,
        due_at: dueIso,
        scheduled_start: values.scheduled_start
          ? new Date(values.scheduled_start).toISOString()
          : dueIso,
        scheduled_end: values.scheduled_end
          ? new Date(values.scheduled_end).toISOString()
          : null,
        description: values.description?.trim() || null,
        checklist,
      };

      const { error } = editingTask
        ? await supabase.from('tasks').update(payload).eq('id', editingTask.id)
        : await supabase.from('tasks').insert({
            ...payload,
            status: defaultStatus,
            created_by: user?.id ?? null,
          });

      if (error) {
        toast.error(error.message || 'Could not save task');
        return;
      }

      if (canAddProjectMember && addToProjectMembers && selectedProject && assigneeId) {
        const nextMembers = [...(selectedProject.member_ids ?? []), assigneeId];
        const { error: memErr } = await supabase.rpc('manage_project_members', {
          p_project_id: selectedProject.id,
          p_member_ids: nextMembers,
          p_owner_id: selectedProject.owner_id,
        });
        if (!memErr) {
          void queryClient.invalidateQueries({ queryKey: ['project'] });
          void queryClient.invalidateQueries({ queryKey: ['projects'] });
        }
      }

      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['calendar_visits'] });
      toast.success(editingTask ? 'Task updated' : 'Task assigned');
      onSaved?.(assigneeId);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save task');
    }
  };

  const handleInvalid = (fieldErrors: FieldErrors<TaskFormInput>) => {
    const first = Object.values(fieldErrors)[0];
    toast.error(first?.message || 'Please check the required task fields');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingTask ? 'Edit task' : 'Assign task'}
    >
      <form onSubmit={handleSubmit(handleSave, handleInvalid)} className="space-y-4">
        <div>
          <Label htmlFor="tk-title">Task title *</Label>
          <Input
            id="tk-title"
            placeholder="Finalise wardrobe elevations"
            {...register('title')}
          />
          {errors.title && (
            <p className="mt-1 text-sm text-destructive">{errors.title.message}</p>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="tk-kind">Type</Label>
            <Select
              id="tk-kind"
              value={watchedKind}
              onChange={(e) =>
                setValue('kind', e.target.value as TaskKind, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            >
              {TASK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k === 'task' ? 'Task' : k === 'install' ? 'Install' : 'Meeting'}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="tk-priority">Priority</Label>
            <Select
              id="tk-priority"
              value={watchedPriority}
              onChange={(e) =>
                setValue('priority', e.target.value as TaskPriority, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            >
              {TASK_PRIORITIES.map((pr) => (
                <option key={pr} value={pr}>
                  {pr}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {!lockedProjectId && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="tk-project">Project (optional)</Label>
              <Select
                id="tk-project"
                value={watchedProjectId}
                onChange={(e) => {
                  setValue('project_id', e.target.value, {
                    shouldDirty: true,
                    shouldValidate: true,
                  });
                  setValue('room_id', '');
                }}
              >
                <option value="">General studio task (No project)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="tk-room">Room (optional)</Label>
              <Select
                id="tk-room"
                disabled={!watchedProjectId}
                value={watchedRoomId}
                onChange={(e) =>
                  setValue('room_id', e.target.value, {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
              >
                <option value="">Whole project / General</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}

        {lockedProjectId && (
          <div>
            <Label htmlFor="tk-room-locked">Room (optional)</Label>
            <Select
              id="tk-room-locked"
              value={watchedRoomId}
              onChange={(e) =>
                setValue('room_id', e.target.value, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            >
              <option value="">Whole project</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="tk-staff">Assign to employee</Label>
            <Select
              id="tk-staff"
              value={watchedAssigneeId}
              onChange={(e) =>
                setValue('assignee_profile_id', e.target.value, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            >
              <option value="">Unassigned</option>
              {team
                .filter((m) => m.active)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({formatRoleLabel(m.role)})
                  </option>
                ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="tk-cont">Contractor / Trade (optional)</Label>
            <Select
              id="tk-cont"
              value={watchedContractorId}
              onChange={(e) =>
                setValue('contractor_id', e.target.value, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            >
              <option value="">None</option>
              {contractors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.trade})
                </option>
              ))}
            </Select>
          </div>
        </div>

        {canAddProjectMember && (
          <label className="flex min-h-[44px] items-center gap-2.5 rounded-lg border border-border bg-secondary/30 px-3 py-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              className="h-4 w-4 accent-primary"
              checked={addToProjectMembers}
              onChange={(e) => setAddToProjectMembers(e.target.checked)}
            />
            <span>
              Also add assignee to <strong>{selectedProject?.name}</strong> team members
            </span>
          </label>
        )}

        <div>
          <Label htmlFor="tk-due">Due date &amp; time</Label>
          <Input id="tk-due" type="datetime-local" {...register('due_at')} />
        </div>

        <div>
          <Label htmlFor="tk-desc">Instructions / Description</Label>
          <Textarea
            id="tk-desc"
            placeholder="Share deliverables, room reference, or expectations..."
            {...register('description')}
          />
        </div>

        {/* Checklist / Subtasks */}
        <div className="space-y-2 rounded-lg border border-border p-3">
          <Label htmlFor="tk-subtask">Checklist items ({checklist.length})</Label>
          <div className="flex gap-2">
            <Input
              id="tk-subtask"
              value={newSubtask}
              onChange={(e) => setNewSubtask(e.target.value)}
              placeholder="Add a step or deliverable..."
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addChecklistItem();
                }
              }}
            />
            <Button type="button" variant="outline" onClick={addChecklistItem}>
              <Plus className="h-4 w-4" />
              <span>Add</span>
            </Button>
          </div>
          {checklist.length > 0 && (
            <ul className="space-y-1.5 pt-1">
              {checklist.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-md bg-secondary/40 px-2.5 py-1.5 text-sm"
                >
                  <span className="truncate">{item.label}</span>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-primary"
                    aria-label={`Remove step ${item.label}`}
                    onClick={() =>
                      setChecklist((prev) => prev.filter((x) => x.id !== item.id))
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting
              ? 'Saving...'
              : editingTask
                ? 'Save changes'
                : 'Assign task'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
