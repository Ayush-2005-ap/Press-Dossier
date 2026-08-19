import { createClient } from '@supabase/supabase-js';

// This file must only ever be imported from server code (API routes).
// It uses the service role key, which bypasses Row Level Security —
// never import this from a "use client" component or expose these
// env vars with a NEXT_PUBLIC_ prefix.

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  throw new Error(
    'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: { persistSession: false },
});

export type EntryRow = {
  id: string;
  url: string;
  publication: string;
  date: string;
  author: string;
  summary: string;
  added_at: string;
};
