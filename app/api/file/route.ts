import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { fetchArticleText, extractFields } from '@/lib/extract';

export async function POST(req: Request) {
  try {
    const { url } = await req.json();
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'Missing url' }, { status: 400 });
    }

    const { data: existing } = await supabase
      .from('entries')
      .select('id')
      .eq('url', url)
      .maybeSingle();
    if (existing) {
      return NextResponse.json(
        { error: 'This URL is already in the archive.' },
        { status: 409 }
      );
    }

    let article: Awaited<ReturnType<typeof fetchArticleText>>;
    try {
      article = await fetchArticleText(url);
    } catch (e: any) {
      // Signal to the client that it should fall back to asking for pasted text.
      return NextResponse.json(
        { error: e.message, needsManualText: true },
        { status: 422 }
      );
    }

    const fields = await extractFields(url, article.text, {
      title: article.title,
      publishedTime: article.publishedTime,
    });

    const { data, error } = await supabase
      .from('entries')
      .insert({
        url,
        publication: fields.publication || 'Unknown',
        date: fields.date || 'Unknown',
        author: fields.author || 'Unknown',
        summary: fields.summary || '',
      })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ entry: data });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Unexpected error' }, { status: 500 });
  }
}
