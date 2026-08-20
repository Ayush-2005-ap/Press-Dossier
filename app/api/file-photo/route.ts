import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { supabase, CLIPPINGS_BUCKET, publicImageUrl } from '@/lib/supabaseClient';

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

// Files a physical/print clipping: uploads the photo to Supabase Storage
// and inserts an entry row with source_type='physical', url=null. Fields
// come from the client (pre-filled by /api/extract-photo, then possibly
// hand-edited) — this route trusts whatever it's given rather than
// re-running extraction, so the review step actually means something.
export async function POST(req: Request) {
  try {
    const { imageDataUrl, publication, date, author, summary } = await req.json();

    if (!imageDataUrl || typeof imageDataUrl !== 'string') {
      return NextResponse.json({ error: 'Missing image' }, { status: 400 });
    }
    const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) {
      return NextResponse.json({ error: 'Invalid image data' }, { status: 400 });
    }
    const [, mimeType, base64] = match;
    const ext = EXT_BY_MIME[mimeType] || 'jpg';
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length === 0) {
      return NextResponse.json({ error: 'Empty image' }, { status: 400 });
    }
    if (bytes.length > 8 * 1024 * 1024) {
      return NextResponse.json({ error: 'Image is too large (max 8MB).' }, { status: 400 });
    }

    const imagePath = `physical/${randomUUID()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from(CLIPPINGS_BUCKET)
      .upload(imagePath, bytes, { contentType: mimeType });
    if (uploadError) {
      return NextResponse.json({ error: `Photo upload failed: ${uploadError.message}` }, { status: 500 });
    }

    const { data, error } = await supabase
      .from('entries')
      .insert({
        url: null,
        source_type: 'physical',
        image_path: imagePath,
        publication: publication || 'Unknown',
        date: date || 'Unknown',
        author: author || 'Unknown',
        summary: summary || '',
      })
      .select()
      .single();

    if (error) {
      // Best-effort cleanup so a failed insert doesn't leave an orphaned file.
      await supabase.storage.from(CLIPPINGS_BUCKET).remove([imagePath]).catch(() => {});
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ entry: { ...data, image_url: publicImageUrl(imagePath) } });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Unexpected error' }, { status: 500 });
  }
}
