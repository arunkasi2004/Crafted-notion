import { useMemo, useState } from 'react';
import { UserMinus, UserPlus, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { formatRoleLabel, type ProfileRow } from '@/lib/supabase';
import { useManageProjectMembers } from './hooks';
import type { ProjectRow } from './schemas';

interface ProjectMembersCardProps {
  project: ProjectRow;
  team: ProfileRow[];
  canManage: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function ProjectMembersCard({ project, team, canManage }: ProjectMembersCardProps) {
  const manageMembers = useManageProjectMembers();
  const [selectedToAdd, setSelectedToAdd] = useState('');

  const activeTeam = useMemo(() => team.filter((m) => m.active), [team]);
  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);

  const currentMemberIds = useMemo(() => project.member_ids ?? [], [project.member_ids]);
  const leadProfile = project.owner_id ? teamMap.get(project.owner_id) ?? null : null;

  const assignedMembers = useMemo(
    () =>
      currentMemberIds
        .filter((id) => id !== project.owner_id)
        .map((id) => teamMap.get(id))
        .filter((m): m is ProfileRow => Boolean(m)),
    [currentMemberIds, project.owner_id, teamMap]
  );

  const availableToAdd = useMemo(
    () =>
      activeTeam.filter(
        (m) => m.id !== project.owner_id && !currentMemberIds.includes(m.id)
      ),
    [activeTeam, project.owner_id, currentMemberIds]
  );

  const totalCount = (leadProfile ? 1 : 0) + assignedMembers.length;

  const handleAddMember = () => {
    if (!selectedToAdd) return;
    const member = teamMap.get(selectedToAdd);
    const nextMembers = [...currentMemberIds, selectedToAdd];
    setSelectedToAdd('');
    manageMembers.mutate({
      projectId: project.id,
      memberIds: nextMembers,
      ownerId: project.owner_id,
      previousMemberIds: currentMemberIds,
      previousOwnerId: project.owner_id,
      actionLabel: `Added ${member?.full_name ?? 'member'} to project`,
    });
  };

  const handleRemoveMember = (member: ProfileRow) => {
    const nextMembers = currentMemberIds.filter((id) => id !== member.id);
    manageMembers.mutate({
      projectId: project.id,
      memberIds: nextMembers,
      ownerId: project.owner_id,
      previousMemberIds: currentMemberIds,
      previousOwnerId: project.owner_id,
      actionLabel: `Removed ${member.full_name} from project`,
    });
  };

  const handleChangeLead = (nextLeadId: string) => {
    if (!nextLeadId || nextLeadId === project.owner_id) return;
    const lead = teamMap.get(nextLeadId);
    const nextMembers = currentMemberIds.filter((id) => id !== nextLeadId);
    manageMembers.mutate({
      projectId: project.id,
      memberIds: nextMembers,
      ownerId: nextLeadId,
      previousMemberIds: currentMemberIds,
      previousOwnerId: project.owner_id,
      actionLabel: `Set ${lead?.full_name ?? 'member'} as project lead`,
    });
  };

  return (
    <Card id="project-team-section">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            <span>Project Team &amp; Members</span>
            <Badge variant="outline">{totalCount}</Badge>
          </CardTitle>
          <CardDescription>
            {canManage
              ? 'Add or remove studio members on this project. Added members get immediate access and task notifications.'
              : 'Studio team assigned to deliver this project.'}
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Project Lead */}
        <div className="space-y-2">
          <Label htmlFor="p-lead-select">Project lead</Label>
          {canManage ? (
            <Select
              id="p-lead-select"
              className="max-w-sm"
              value={project.owner_id ?? ''}
              disabled={manageMembers.isPending}
              onChange={(e) => handleChangeLead(e.target.value)}
            >
              <option value="">Select project lead...</option>
              {activeTeam.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} ({formatRoleLabel(m.role)})
                </option>
              ))}
            </Select>
          ) : leadProfile ? (
            <div className="flex items-center gap-3 rounded-lg border border-border bg-secondary/20 px-3.5 py-2.5 max-w-sm">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                {getInitials(leadProfile.full_name)}
              </div>
              <div className="min-w-0">
                <p className="truncate font-medium text-foreground">{leadProfile.full_name}</p>
                <p className="text-xs text-muted-foreground">{formatRoleLabel(leadProfile.role)} · Lead</p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No project lead assigned.</p>
          )}
        </div>

        {/* Add Member Controls */}
        {canManage && (
          <div className="space-y-2">
            <Label htmlFor="p-add-member-select">Add member to project</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                id="p-add-member-select"
                className="min-w-[220px] flex-1 max-w-sm"
                value={selectedToAdd}
                disabled={manageMembers.isPending || availableToAdd.length === 0}
                onChange={(e) => setSelectedToAdd(e.target.value)}
              >
                <option value="">
                  {availableToAdd.length === 0
                    ? 'All active studio staff are already assigned'
                    : 'Choose employee / team member...'}
                </option>
                {availableToAdd.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({formatRoleLabel(m.role)})
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                disabled={!selectedToAdd || manageMembers.isPending}
                onClick={handleAddMember}
              >
                <UserPlus className="h-4 w-4" />
                <span>Add member</span>
              </Button>
            </div>
          </div>
        )}

        {/* Assigned Members List */}
        <div className="space-y-2">
          <Label>Assigned members ({assignedMembers.length})</Label>
          {assignedMembers.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              No additional team members assigned yet.
              {canManage ? ' Select an employee above and click Add member.' : ''}
            </p>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {assignedMembers.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-foreground">
                      {getInitials(member.full_name)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{member.full_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatRoleLabel(member.role)}
                      </p>
                    </div>
                  </div>
                  {canManage && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="shrink-0 text-muted-foreground hover:text-primary"
                      aria-label={`Remove ${member.full_name} from project`}
                      disabled={manageMembers.isPending}
                      onClick={() => handleRemoveMember(member)}
                    >
                      <UserMinus className="h-4 w-4" />
                      <span>Remove</span>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
