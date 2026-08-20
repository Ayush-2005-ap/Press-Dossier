import { NextResponse } from 'next/server';
import { supabase, CLIPPINGS_BUCKET } from '@/lib/supabaseClient';

export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } }
) {
  // .select() so we get back what was deleted — a physical clipping's
  // image_path tells us what to also remove from storage, otherwise its
  // photo would be orphaned in the bucket forever.
  const { data, error } = await supabase
    .from('entries')
    .delete()
    .eq('id', params.id)
    .select('image_path')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (data?.image_path) {
    await supabase.storage.from(CLIPPINGS_BUCKET).remove([data.image_path]).catch(() => {});
  }

  return NextResponse.json({ ok: true });
}
