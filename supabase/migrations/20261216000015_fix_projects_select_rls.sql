-- Fix projects_select_scoped RLS policy so INSERT ... RETURNING works for Designers
-- without self-querying public.projects inside can_access_project(id) under the same statement snapshot.

drop policy if exists "projects_select_scoped" on public.projects;

create policy "projects_select_scoped"
  on public.projects
  for select
  to authenticated
  using (
    public.is_owner()
    or (
      public.current_user_role() = 'designer'
      and (
        owner_id = auth.uid()
        or auth.uid() = any(coalesce(member_ids, '{}'))
        or created_by = auth.uid()
      )
    )
    or public.current_user_role() = 'procurement'
  );
