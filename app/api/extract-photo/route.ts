import { NextResponse } from 'next/server';
import { extractFieldsFromImage } from '@/lib/extract';

// Preview-only: runs vision extraction on a photo and returns suggested
// fields WITHOUT saving anything, so the user can review/edit before
// filing. No storage write happens here — safe to retry freely.
export async function POST(req: Request) {
  try {
    const { imageDataUrl } = await req.json();
    if (!imageDataUrl || typeof imageDataUrl !== 'string' || !imageDataUrl.startsWith('data:image/')) {
      return NextResponse.json({ error: 'Missing or invalid image' }, { status: 400 });
    }

    const fields = await extractFieldsFromImage(imageDataUrl);
    return NextResponse.json({ fields });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Unexpected error' }, { status: 500 });
  }
}
