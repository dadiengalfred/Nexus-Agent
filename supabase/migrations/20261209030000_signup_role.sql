-- Self sign-up gets full Nexus access (owner's decision, 2026-12-09). The API reads the role from
-- app_metadata, which users cannot write themselves; accounts created with a role keep it.
create or replace function public.nexus_signup_role() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.raw_app_meta_data->>'nexus_role' is null then
    new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb)
      || jsonb_build_object('nexus_role', 'admin');
  end if;
  return new;
end;
$$;

-- A trigger function, not an RPC: keep it off the public API.
revoke execute on function public.nexus_signup_role() from public, anon, authenticated;

drop trigger if exists nexus_signup_role on auth.users;
create trigger nexus_signup_role
  before insert on auth.users
  for each row execute function public.nexus_signup_role();
