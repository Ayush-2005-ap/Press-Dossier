import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { searchCoverage } from '@/lib/extract';

export async function POST(req: Request) {
  try {
    const { query } = await req.json();
    if (!query || typeof query !== 'string') {
      return NextResponse.json({ error: 'Missing query' }, { status: 400 });
    }

    let results;
    try {
      results = (await searchCoverage(query)).slice(0, 12);
    } catch (e: any) {
      return NextResponse.json(
        { error: e.message || 'Search failed' },
        { status: 502 }
      );
    }

    const { data: existingRows } = await supabase.from('entries').select('url');
    const existingUrls = new Set((existingRows || []).map((r: { url: string }) => r.url));
    const withStatus = results.map((r) => ({ ...r, alreadyFiled: existingUrls.has(r.url) }));

    return NextResponse.json({ results: withStatus });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Unexpected error' }, { status: 500 });
  }
}
