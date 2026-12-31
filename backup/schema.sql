-- Run once in the Supabase SQL Editor. No Cloudflare dependency.
-- The ledger is only accessible through the server's service role.
create table if not exists public.backup_exchange_state (
 id smallint primary key check (id = 1),
 revision bigint not null default 0,
 enabled boolean not null default false,
 mode text not null default 'standby' check (mode in ('standby','migrated','isolated')),
 ledger text,
 updated_at timestamptz not null default now()
);
alter table public.backup_exchange_state enable row level security;
revoke all on public.backup_exchange_state from public, anon, authenticated;
insert into public.backup_exchange_state (id) values (1) on conflict (id) do nothing;

create or replace function public.backup_exchange_read() returns jsonb
language sql security definer set search_path = '' as $$
 select jsonb_build_object('revision',revision,'enabled',enabled,'mode',mode,'ledger',ledger,'updatedAt',updated_at)
 from public.backup_exchange_state where id=1
$$;
create or replace function public.backup_exchange_cas(expected_revision bigint, new_ledger text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 update public.backup_exchange_state set ledger=new_ledger, revision=revision+1, updated_at=now()
 where id=1 and revision=expected_revision and enabled and ledger is not null;
 return found;
end;
$$;
create or replace function public.backup_exchange_seed(expected_revision bigint, new_ledger text, new_mode text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if new_mode not in ('migrated','isolated') then raise exception 'Invalid mode'; end if;
 update public.backup_exchange_state set ledger=new_ledger, mode=new_mode, revision=revision+1, updated_at=now(),enabled=false
 where id=1 and revision=expected_revision and not enabled and ledger is null;
 return found;
end;
$$;
create or replace function public.backup_exchange_enable(expected_revision bigint, new_enabled boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 update public.backup_exchange_state set enabled=new_enabled, revision=revision+1,updated_at=now()
 where id=1 and revision=expected_revision and ledger is not null;
 return found;
end;
$$;
revoke all on function public.backup_exchange_read() from public, anon, authenticated;
revoke all on function public.backup_exchange_cas(bigint,text) from public, anon, authenticated;
revoke all on function public.backup_exchange_seed(bigint,text,text) from public, anon, authenticated;
revoke all on function public.backup_exchange_enable(bigint,boolean) from public, anon, authenticated;
grant execute on function public.backup_exchange_read() to service_role;
grant execute on function public.backup_exchange_cas(bigint,text) to service_role;
grant execute on function public.backup_exchange_seed(bigint,text,text) to service_role;
grant execute on function public.backup_exchange_enable(bigint,boolean) to service_role;

alter table public.backup_exchange_state add column if not exists source_revision bigint;
alter table public.backup_exchange_state add column if not exists source_exported_at timestamptz;
alter table public.backup_exchange_state add column if not exists last_sync_at timestamptz;

create or replace function public.backup_exchange_read() returns jsonb
language sql security definer set search_path = '' as $$
 select jsonb_build_object('revision',revision,'enabled',enabled,'mode',mode,'ledger',ledger,'updatedAt',updated_at,
  'sourceRevision',source_revision,'sourceExportedAt',source_exported_at,'lastSyncAt',last_sync_at)
 from public.backup_exchange_state where id=1
$$;

create or replace function public.backup_exchange_replicate(expected_revision bigint, new_ledger text, remote_revision bigint, exported_at timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 update public.backup_exchange_state set ledger=new_ledger, mode='migrated', revision=revision+1,
  updated_at=now(), source_revision=remote_revision, source_exported_at=exported_at, last_sync_at=now()
 where id=1 and revision=expected_revision and not enabled and mode<>'isolated'
 and (source_revision is null or remote_revision>source_revision);
 return found;
end;
$$;
revoke all on function public.backup_exchange_read() from public, anon, authenticated;
grant execute on function public.backup_exchange_read() to service_role;
revoke all on function public.backup_exchange_replicate(bigint,text,bigint,timestamptz) from public, anon, authenticated;
grant execute on function public.backup_exchange_replicate(bigint,text,bigint,timestamptz) to service_role;
