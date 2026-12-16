-- Phase 0 Migration 1: Extensions and foundational trigger helpers

create extension if not exists pgcrypto;

-- Automatically updates updated_at in UTC on every UPDATE
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;
