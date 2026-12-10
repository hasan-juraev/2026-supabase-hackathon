-- DocDrop: schema, RLS, storage bucket and RPCs
-- Run once in the Supabase SQL Editor (safe to re-run).

create extension if not exists pgcrypto with schema extensions;

-- =========================================================
-- Tables
-- =========================================================

create table if not exists public.documents (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  doc_type     text not null check (doc_type in ('passport', 'residence_card', 'transcript', 'other')),
  file_name    text not null check (char_length(file_name) <= 200),
  storage_path text not null unique,
  mime_type    text,
  size_bytes   bigint,
  created_at   timestamptz not null default now(),
  delete_at    timestamptz not null default now() + interval '30 days'
);

create table if not exists public.share_links (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references public.documents (id) on delete cascade,
  owner_id        uuid not null references auth.users (id) on delete cascade,
  recipient_label text not null check (char_length(recipient_label) between 1 and 80),
  token_hash      text not null unique,
  max_views       int  not null default 1 check (max_views between 1 and 5),
  view_count      int  not null default 0,
  expires_at      timestamptz not null,
  revoked_at      timestamptz,
  created_at      timestamptz not null default now()
);

create table if not exists public.access_logs (
  id              bigint generated always as identity primary key,
  link_id         uuid references public.share_links (id) on delete cascade,
  document_id     uuid references public.documents (id) on delete cascade,
  owner_id        uuid references auth.users (id) on delete cascade,
  recipient_label text,
  result          text not null check (result in ('opened', 'not_found', 'expired', 'revoked', 'used_up', 'rate_limited')),
  ip_prefix       text,
  user_agent      text,
  created_at      timestamptz not null default now()
);

create index if not exists documents_owner_idx      on public.documents (owner_id);
create index if not exists documents_delete_at_idx  on public.documents (delete_at);
create index if not exists share_links_document_idx on public.share_links (document_id);
create index if not exists share_links_owner_idx    on public.share_links (owner_id);
create index if not exists access_logs_owner_idx    on public.access_logs (owner_id, created_at desc);
create index if not exists access_logs_ip_idx       on public.access_logs (ip_prefix, created_at desc);

-- =========================================================
-- Document rules: IDOR guard + 30-day retention cap
-- =========================================================

create or replace function public.enforce_document_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    -- IDOR guard: a row may only point at a file inside the owner's own folder,
    -- named exactly <owner_id>/<uuid>.<ext>. A prefix check alone is not enough:
    -- '<me>/../<victim>/<file>' passes it, and URL parsing in the Storage client
    -- resolves the '..', so open-link would sign the victim's file.
    if new.owner_id is null
       or new.storage_path is null
       or new.storage_path !~ ('^' || new.owner_id::text
            || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$') then
      raise exception 'storage_path must be <your user id>/<uuid>.<jpg|png|webp|pdf>';
    end if;
  else
    -- these can never change after upload
    new.created_at   := old.created_at;
    new.owner_id     := old.owner_id;
    new.storage_path := old.storage_path;
  end if;

  -- retention cap: never keep a file more than 30 days after upload
  if new.delete_at > new.created_at + interval '30 days' then
    new.delete_at := new.created_at + interval '30 days';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_document_rules on public.documents;
create trigger enforce_document_rules
  before insert or update on public.documents
  for each row execute function public.enforce_document_rules();

-- =========================================================
-- Privileges + RLS
-- =========================================================

alter table public.documents   enable row level security;
alter table public.share_links enable row level security;
alter table public.access_logs enable row level security;

revoke all on public.documents, public.share_links, public.access_logs from anon;
revoke all on public.documents, public.share_links, public.access_logs from authenticated;
grant select, insert, update, delete on public.documents to authenticated;
grant select on public.share_links, public.access_logs to authenticated;   -- writes only through RPCs
grant all on public.documents, public.share_links, public.access_logs to service_role;

drop policy if exists "documents: owner read" on public.documents;
create policy "documents: owner read" on public.documents
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "documents: owner insert" on public.documents;
create policy "documents: owner insert" on public.documents
  for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists "documents: owner update" on public.documents;
create policy "documents: owner update" on public.documents
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "documents: owner delete" on public.documents;
create policy "documents: owner delete" on public.documents
  for delete to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "share_links: owner read" on public.share_links;
create policy "share_links: owner read" on public.share_links
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "access_logs: owner read" on public.access_logs;
create policy "access_logs: owner read" on public.access_logs
  for select to authenticated using (owner_id = (select auth.uid()));

-- =========================================================
-- Storage: private bucket, owner-only folders
-- =========================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "documents bucket: owner upload" on storage.objects;
create policy "documents bucket: owner upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "documents bucket: owner read" on storage.objects;
create policy "documents bucket: owner read" on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "documents bucket: owner delete" on storage.objects;
create policy "documents bucket: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- =========================================================
-- RPCs for the sender (signed-in, incl. anonymous users)
-- =========================================================

-- Returns the plain token ONCE. Only its SHA-256 hash is stored.
create or replace function public.create_share_link(
  p_document_id     uuid,
  p_recipient_label text,
  p_max_views       int default 1,
  p_valid_hours     int default 24
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;

  if not exists (
    select 1 from public.documents d
    where d.id = p_document_id
      and d.owner_id = auth.uid()
      and d.delete_at > now()
  ) then
    raise exception 'document not found';
  end if;

  if p_valid_hours not between 1 and 72 then
    raise exception 'links can be valid for 1 to 72 hours';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');  -- 256-bit

  insert into public.share_links (document_id, owner_id, recipient_label, token_hash, max_views, expires_at)
  values (
    p_document_id,
    auth.uid(),
    trim(p_recipient_label),
    encode(extensions.digest(v_token, 'sha256'), 'hex'),
    p_max_views,
    now() + make_interval(hours => p_valid_hours)
  );

  return v_token;
end;
$$;

create or replace function public.revoke_share_link(p_link_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.share_links
     set revoked_at = now()
   where id = p_link_id
     and owner_id = auth.uid()
     and revoked_at is null;
$$;

-- =========================================================
-- RPCs for the open-link Edge Function (service role ONLY)
-- =========================================================

-- What the receiver sees before opening. Does not use a view.
create or replace function public.peek_share_link(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'recipient_label', l.recipient_label,
    'doc_type',        d.doc_type,
    'views_left',      greatest(l.max_views - l.view_count, 0),
    'expires_at',      l.expires_at,
    'status', case
      when l.revoked_at is not null                       then 'revoked'
      when l.expires_at <= now() or d.delete_at <= now()  then 'expired'
      when l.view_count >= l.max_views                    then 'used_up'
      else 'active'
    end
  )
  from public.share_links l
  join public.documents d on d.id = l.document_id
  where l.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
$$;

-- Uses one view atomically and logs every attempt.
create or replace function public.consume_share_link(
  p_token      text,
  p_ip_prefix  text,
  p_user_agent text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash        text := encode(extensions.digest(p_token, 'sha256'), 'hex');
  v_ua          text := left(coalesce(p_user_agent, ''), 200);
  v_link_id     uuid;
  v_document_id uuid;
  v_owner_id    uuid;
  v_label       text;
  v_views_left  int;
  v_path        text;
  v_mime        text;
  v_doc_type    text;
  v_reason      text;
begin
  -- brute-force guard: max 20 failed opens per IP prefix per 10 minutes
  if p_ip_prefix is not null and (
    select count(*) from public.access_logs a
    where a.ip_prefix = p_ip_prefix
      and a.result <> 'opened'
      and a.created_at > now() - interval '10 minutes'
  ) >= 20 then
    insert into public.access_logs (result, ip_prefix, user_agent)
    values ('rate_limited', p_ip_prefix, v_ua);
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  -- one atomic UPDATE: two fast clicks can't both open a 1-view link
  update public.share_links l
     set view_count = l.view_count + 1
    from public.documents d
   where d.id = l.document_id
     and d.delete_at > now()
     and l.token_hash = v_hash
     and l.revoked_at is null
     and l.expires_at > now()
     and l.view_count < l.max_views
  returning l.id, l.document_id, l.owner_id, l.recipient_label,
            l.max_views - l.view_count, d.storage_path, d.mime_type, d.doc_type
       into v_link_id, v_document_id, v_owner_id, v_label,
            v_views_left, v_path, v_mime, v_doc_type;

  if found then
    insert into public.access_logs (link_id, document_id, owner_id, recipient_label, result, ip_prefix, user_agent)
    values (v_link_id, v_document_id, v_owner_id, v_label, 'opened', p_ip_prefix, v_ua);

    return jsonb_build_object(
      'ok', true,
      'storage_path', v_path,
      'mime_type', v_mime,
      'doc_type', v_doc_type,
      'views_left', v_views_left
    );
  end if;

  -- failed: work out why, and log it so the owner can see blocked attempts
  select l.id, l.document_id, l.owner_id, l.recipient_label,
         case
           when l.revoked_at is not null                      then 'revoked'
           when l.expires_at <= now() or d.delete_at <= now() then 'expired'
           else 'used_up'
         end
    into v_link_id, v_document_id, v_owner_id, v_label, v_reason
    from public.share_links l
    join public.documents d on d.id = l.document_id
   where l.token_hash = v_hash;

  if not found then
    v_reason := 'not_found';
  end if;

  insert into public.access_logs (link_id, document_id, owner_id, recipient_label, result, ip_prefix, user_agent)
  values (v_link_id, v_document_id, v_owner_id, v_label, v_reason, p_ip_prefix, v_ua);

  return jsonb_build_object('ok', false, 'reason', v_reason);
end;
$$;

-- Function privileges (Supabase grants EXECUTE to anon by default, so lock it down)
revoke execute on function public.create_share_link(uuid, text, int, int) from public, anon;
revoke execute on function public.revoke_share_link(uuid)                 from public, anon;
grant  execute on function public.create_share_link(uuid, text, int, int) to authenticated;
grant  execute on function public.revoke_share_link(uuid)                 to authenticated;

revoke execute on function public.peek_share_link(text)                   from public, anon, authenticated;
revoke execute on function public.consume_share_link(text, text, text)    from public, anon, authenticated;
grant  execute on function public.peek_share_link(text)                   to service_role;
grant  execute on function public.consume_share_link(text, text, text)    to service_role;

-- =========================================================
-- Realtime: live "opened" alerts (RLS still applies)
-- =========================================================

do $$
begin
  alter publication supabase_realtime add table public.access_logs;
exception when others then
  raise notice 'realtime publication: %', sqlerrm;
end $$;

-- Next: deploy the Edge Functions, then run supabase/cron.sql
