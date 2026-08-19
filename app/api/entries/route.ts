import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';

// Without this, Next.js caches this GET route's response at build/deploy
// time, so newly filed entries wouldn't show up until the next deploy.
export const dynamic = 'force-dynamic';

export async function GET() {
  const { data, error } = await supabase
    .from('entries')
    .select('*')
    .order('added_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ entries: data });
}
