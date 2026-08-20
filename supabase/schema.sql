-- Run this in the Supabase SQL editor (Project → SQL Editor → New query) once,
-- before deploying. It creates the shared table the app reads and writes,
-- plus the storage bucket for photographed physical/print clippings.

create extension if not exists pgcrypto;

create table if not exists entries (
  id uuid primary key default gen_random_uuid(),
  -- Nullable: physical/print clippings (source_type = 'physical') have no
  -- article URL, only a photo. The unique constraint still works fine with
  -- multiple NULLs — Postgres treats each NULL as distinct.
  url text unique,
  publication text not null default 'Unknown',
  date text not null default 'Unknown',
  author text not null default 'Unknown',
  summary text not null default '',
  added_at timestamptz not null default now(),
  -- Storage path (within the 'clippings' bucket below) for a physical
  -- clipping's photo. NULL for online entries.
  image_path text,
  source_type text not null default 'online'
);

alter table entries add constraint entries_source_type_check
  check (source_type in ('online', 'physical'));

-- A physical clipping must have a photo; an online one must have a URL.
alter table entries add constraint entries_source_consistency_check
  check (
    (source_type = 'online' and url is not null)
    or (source_type = 'physical' and image_path is not null)
  );

create index if not exists entries_added_at_idx on entries (added_at desc);
create index if not exists entries_source_type_idx on entries (source_type);

-- Row Level Security stays OFF here on purpose: this table is only ever read
-- and written by the server (via the service role key in the Next.js API
-- routes), never directly from the browser, so RLS policies aren't needed.
-- Do not expose SUPABASE_SERVICE_ROLE_KEY to the client — it bypasses RLS
-- entirely and must stay a server-only environment variable.

-- Storage bucket for the uploaded clipping photos. Public so
-- getPublicUrl() returns directly-usable <img> URLs; writes still only
-- ever happen server-side via the service role key (same model as above).
insert into storage.buckets (id, name, public)
values ('clippings', 'clippings', true)
on conflict (id) do nothing;
