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
  // Force every request this client makes to skip Next.js's fetch cache.
  // `export const dynamic = 'force-dynamic'` on the route alone wasn't
  // enough — Supabase's internal fetch calls were still occasionally
  // served from Vercel's Data Cache, showing stale rows after refresh.
  global: {
    fetch: (input: RequestInfo | URL, init?: RequestInit) =>
      fetch(input, { ...init, cache: 'no-store' }),
  },
});

export type EntryRow = {
  id: string;
  url: string | null;
  publication: string;
  date: string;
  author: string;
  summary: string;
  added_at: string;
  image_path: string | null;
  source_type: 'online' | 'physical';
};

/** Storage bucket holding photographed physical/print clippings. Public,
 *  so getPublicUrl() below returns a directly-usable <img> URL. */
export const CLIPPINGS_BUCKET = 'clippings';

export function publicImageUrl(imagePath: string): string {
  return supabase.storage.from(CLIPPINGS_BUCKET).getPublicUrl(imagePath).data.publicUrl;
}
