import { NextResponse } from 'next/server';
import { supabase, publicImageUrl } from '@/lib/supabaseClient';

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

  // image_path is a storage path, not a browsable URL — resolve it here so
  // the client never has to know the bucket layout.
  const entries = (data || []).map((e) =>
    e.image_path ? { ...e, image_url: publicImageUrl(e.image_path) } : e
  );

  return NextResponse.json({ entries });
}
