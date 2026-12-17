-- =============================================================================
-- IQ CarPlay — 002: admins, roles, permissions (RBAC)
-- Admins are Supabase Auth users. Mobile users are NOT Supabase Auth users:
-- they authenticate with licence tokens issued by the IQ CarPlay API.
-- =============================================================================

create table public.roles (
  id          smallint generated always as identity primary key,
  key         text not null unique check (key ~ '^[a-z_]{2,40}$'),
  name_ar     text not null,
  name_en     text not null,
  description text,
  is_system   boolean not null default false,
  created_at  timestamptz not null default now()
);

create table public.permissions (
  id             smallint generated always as identity primary key,
  key            text not null unique check (key ~ '^[a-z_]+\.[a-z_]+$'),
  group_key      text not null,
  description_ar text not null
);

create table public.role_permissions (
  role_id       smallint not null references public.roles (id) on delete cascade,
  permission_id smallint not null references public.permissions (id) on delete cascade,
  primary key (role_id, permission_id)
);

create index role_permissions_permission_idx on public.role_permissions (permission_id);

create table public.admins (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text not null unique,
  full_name     text not null check (length(full_name) between 2 and 120),
  role_id       smallint not null references public.roles (id),
  is_active     boolean not null default true,
  last_login_at timestamptz,
  created_by    uuid references public.admins (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index admins_role_idx on public.admins (role_id);

create trigger admins_updated_at before update on public.admins
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Permission helpers (used by RLS policies and admin functions)
-- -----------------------------------------------------------------------------
create or replace function public.current_admin_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id
  from public.admins a
  where a.id = (select auth.uid()) and a.is_active;
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admins a
    join public.roles r on r.id = a.role_id
    where a.id = (select auth.uid()) and a.is_active and r.key = 'super_admin'
  );
$$;

create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_super_admin()
      or exists (
        select 1
        from public.admins a
        join public.role_permissions rp on rp.role_id = a.role_id
        join public.permissions p on p.id = rp.permission_id
        where a.id = (select auth.uid())
          and a.is_active
          and p.key = p_permission
      );
$$;

create or replace function public.my_permissions()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.is_super_admin() then (select array_agg(key order by key) from public.permissions)
    else coalesce((
      select array_agg(p.key order by p.key)
      from public.admins a
      join public.role_permissions rp on rp.role_id = a.role_id
      join public.permissions p on p.id = rp.permission_id
      where a.id = (select auth.uid()) and a.is_active
    ), '{}')
  end;
$$;

create or replace function public.require_permission(p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission(p_permission) then
    raise exception 'forbidden: missing permission %', p_permission
      using errcode = '42501';
  end if;
end;
$$;
