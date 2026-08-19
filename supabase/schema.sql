-- Run this in the Supabase SQL editor (Project → SQL Editor → New query) once,
-- before deploying. It creates the shared table the app reads and writes.

create extension if not exists pgcrypto;

create table if not exists entries (
  id uuid primary key default gen_random_uuid(),
  url text not null unique,
  publication text not null default 'Unknown',
  date text not null default 'Unknown',
  author text not null default 'Unknown',
  summary text not null default '',
  added_at timestamptz not null default now()
);

create index if not exists entries_added_at_idx on entries (added_at desc);

-- Row Level Security stays OFF here on purpose: this table is only ever read
-- and written by the server (via the service role key in the Next.js API
-- routes), never directly from the browser, so RLS policies aren't needed.
-- Do not expose SUPABASE_SERVICE_ROLE_KEY to the client — it bypasses RLS
-- entirely and must stay a server-only environment variable.
