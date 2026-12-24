import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '@/features/auth/authContext';
import { ProjectMembersCard } from '@/features/projects/ProjectMembersCard';
import type { ProjectRow } from '@/features/projects/schemas';
import { TaskFormModal } from '@/features/tasks/TaskFormModal';
import { supabase, type ProfileRow } from '@/lib/supabase';

describe('ProjectMembersCard Add & Remove Members', () => {
  const lead: ProfileRow = {
    id: '11111111-1111-1111-1111-111111111111',
    full_name: 'Ar. Meera',
    role: 'designer',
    labour_rate_per_hour: 1500,
    active: true,
    created_by: null,
    archived_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
  const engineer: ProfileRow = {
    id: '22222222-2222-2222-2222-222222222222',
    full_name: 'Rohan Site',
    role: 'site_engineer',
    labour_rate_per_hour: 900,
    active: true,
    created_by: null,
    archived_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
  const designerTwo: ProfileRow = {
    id: '33333333-3333-3333-3333-333333333333',
    full_name: 'Kavya Studio',
    role: 'designer',
    labour_rate_per_hour: 1200,
    active: true,
    created_by: null,
    archived_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const project: ProjectRow = {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    name: 'Indiranagar Villa',
    client_id: null,
    site_address: 'Bangalore',
    project_type: 'Full Home Interior',
    stage: 'Design',
    stage_entered_at: '2026-01-01T00:00:00Z',
    size: 'Medium',
    start_date: null,
    target_date: null,
    budget: 0,
    owner_id: lead.id,
    member_ids: [engineer.id],
    lead_id: null,
    notes: null,
    created_by: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    archived_at: null,
  };

  function renderCard(canManage = true) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider
          value={{
            user: null,
            session: null,
            profile: lead,
            loading: false,
            signOut: async () => {},
          }}
        >
          <ProjectMembersCard
            project={project}
            team={[lead, engineer, designerTwo]}
            canManage={canManage}
          />
        </AuthContext.Provider>
      </QueryClientProvider>
    );
  }

  it('calls manage_project_members when adding and removing members', async () => {
    const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValue({
      data: { project_id: project.id, owner_id: lead.id, member_ids: [engineer.id, designerTwo.id] },
      error: null,
      count: null,
      status: 200,
      statusText: 'OK',
      success: true,
    } as never);

    renderCard(true);

    const trigger = screen.getByRole('combobox', { name: /Add member to project/i });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: /Kavya Studio/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add member/i }));

    await waitFor(() =>
      expect(rpcSpy).toHaveBeenCalledWith('manage_project_members', {
        p_project_id: project.id,
        p_member_ids: [engineer.id, designerTwo.id],
        p_owner_id: lead.id,
      })
    );

    fireEvent.click(screen.getByRole('button', { name: /Remove Rohan Site from project/i }));

    await waitFor(() =>
      expect(rpcSpy).toHaveBeenCalledWith('manage_project_members', {
        p_project_id: project.id,
        p_member_ids: [],
        p_owner_id: lead.id,
      })
    );

    rpcSpy.mockRestore();
  });

  it('hides add/remove controls when read-only', () => {
    renderCard(false);
    expect(screen.queryByRole('button', { name: /Add member/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove Rohan Site from project/i })).toBeNull();
    expect(screen.getByText('Rohan Site')).toBeTruthy();
  });
});

describe('TaskFormModal Submit & Reset Stability', () => {
  it('retains typed title, priority, and checklist items across interactions and inserts task', async () => {
    const insertSpy = vi.fn().mockResolvedValue({ error: null });
    const fromSpy = vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'tasks') {
        return { insert: insertSpy } as never;
      }
      return {
        select: () => ({
          is: () => ({
            order: () => ({
              order: async () => ({ data: [], error: null }),
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      } as never;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onClose = vi.fn();
    const onSaved = vi.fn();

    render(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider
          value={{
            user: { id: 'owner-1' } as never,
            session: null,
            profile: {
              id: 'owner-1',
              full_name: 'Owner Test',
              role: 'owner',
              labour_rate_per_hour: 2000,
              active: true,
              created_by: null,
              archived_at: null,
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
            },
            loading: false,
            signOut: async () => {},
          }}
        >
          <TaskFormModal open onClose={onClose} onSaved={onSaved} />
        </AuthContext.Provider>
      </QueryClientProvider>
    );

    const titleInput = screen.getByLabelText(/Task title/i);
    fireEvent.change(titleInput, { target: { value: 'Prepare elevation drawings' } });

    const priorityTrigger = screen.getByRole('combobox', { name: /Priority/i });
    fireEvent.click(priorityTrigger);
    fireEvent.click(screen.getByRole('option', { name: 'Urgent' }));

    const stepInput = screen.getByLabelText(/Checklist items/i);
    fireEvent.change(stepInput, { target: { value: 'Verify wardrobe width' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));

    expect((titleInput as HTMLInputElement).value).toBe('Prepare elevation drawings');
    expect(screen.getByText('Verify wardrobe width')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Assign task/i }));

    await waitFor(() =>
      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Prepare elevation drawings',
          priority: 'Urgent',
          kind: 'task',
          project_id: null,
          created_by: 'owner-1',
          checklist: [expect.objectContaining({ label: 'Verify wardrobe width', done: false })],
        })
      )
    );

    expect(onClose).toHaveBeenCalled();
    fromSpy.mockRestore();
  });
});
