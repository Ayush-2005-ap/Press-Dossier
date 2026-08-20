# Press Dossier — CCS Coverage Tracker

Next.js + Supabase rebuild of the media tracker. Paste a URL, it fetches
the page, asks OpenAI to extract publication / date / author / summary,
and files it in a shared archive everyone on the team sees. Includes a
keyword web-search button ("Discover new coverage") to find new mentions
on demand.

## 1. Set up Supabase

1. Create a project at [supabase.com](https://supabase.com) (free tier is fine).
2. In the project, go to **SQL Editor → New query**, paste the contents of
   `supabase/schema.sql`, and run it. This creates the `entries` table and
   the `clippings` storage bucket (for photographed physical clippings).
3. Go to **Project Settings → API** and copy:
   - **Project URL** → this is `SUPABASE_URL`
   - **service_role key** (not the `anon` key) → this is `SUPABASE_SERVICE_ROLE_KEY`

   The service role key is powerful — it bypasses row-level security. It's
   only ever used server-side in this app (inside the API routes), never
   sent to the browser. Don't prefix it with `NEXT_PUBLIC_`.

## 2. Get an OpenAI API key

Create one at [platform.openai.com/api-keys](https://platform.openai.com/api-keys).
This is used server-side by the API routes for both field extraction
(`gpt-5.5` by default — see `lib/extract.ts` if you want a cheaper/different
model) and the "Discover new coverage" web search.

## 3. Configure environment variables

Copy `.env.example` to `.env.local` for local dev:

```bash
cp .env.example .env.local
```

Fill in:

```
OPENAI_API_KEY=sk-...
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

## 4. Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## 5. Deploy to Vercel

1. Push this folder to a GitHub repo (or run `vercel` from inside it via the Vercel CLI).
2. Import the repo in [vercel.com/new](https://vercel.com/new).
3. In the project's **Settings → Environment Variables**, add the same three
   variables from step 3 (`OPENAI_API_KEY`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`).
4. Deploy. No one visiting the site will need to enter an API key — it's
   read from the server environment on every request.

## How the pieces fit together

- `app/page.tsx` — the dashboard UI (client component), calls the API routes below.
- `app/api/entries` — `GET` lists all entries.
- `app/api/entries/[id]` — `DELETE` removes one entry.
- `app/api/file` — `POST { url }`: fetches the page, extracts fields via OpenAI, inserts into Supabase.
- `app/api/file-with-text` — `POST { url, text }`: same, but for when auto-fetch fails and someone pastes the article text.
- `app/api/discover` — `POST { query }`: runs a keyword web search and flags which results are already filed.
- `app/api/extract-photo` — `POST { imageDataUrl }`: vision-extracts suggested fields from a photographed physical clipping. Preview only — doesn't save anything, so it's safe to retry.
- `app/api/file-photo` — `POST { imageDataUrl, publication, date, author, summary }`: uploads the photo to the `clippings` storage bucket and inserts a `source_type: 'physical'` entry with the given (reviewed/edited) fields.
- `lib/extract.ts` — shared server-side helpers (page fetching, OpenAI calls, search-result parsing).
- `lib/supabaseClient.ts` — server-only Supabase client (service role key) + storage helpers.

## Physical (print-only) clippings

Coverage that only exists in print has no article URL, so it's filed differently:
photograph the clipping, upload it in the "File a physical clipping" section, and
OpenAI's vision reads the photo to suggest publication/date/author/summary — shown
in an editable form so you can correct anything before saving (photographed
newsprint is inherently less reliable to auto-read than clean web text). These
entries (`source_type: 'physical'`) show up in their own "Physical clippings"
shelf, separate from the online archive grid, with the photo as the card visual
instead of an outbound link.

## Notes / things worth knowing

- **"Discover new coverage" is on-demand, not a background monitor.** Click it whenever you want to check what's new; it doesn't run on a schedule by itself. If you want true always-on monitoring (e.g. a daily automatic sweep with notifications), that needs a scheduled job — Vercel Cron is a natural fit and can call `/api/discover` on a timer; ask if you want that wired up.
- **Page fetching relies on a public reader service** (`r.jina.ai`) to get around the fact that most publisher sites block direct fetches — no key needed. Some paywalled or heavily scripted sites still won't come through — that's what the "paste the article text" fallback on the intake form is for.
- **"Discover new coverage" runs a live web search via OpenAI's `web_search` tool** (Responses API), reusing `OPENAI_API_KEY` — no separate search-provider key required.
- **Physical-clipping photos are resized/compressed client-side** (max 1600px, JPEG) before upload, both to keep the vision-extraction call cheap and to stay under Vercel's request body size limit.
- Dependencies are installed and `npm run build` passes as of the last update to this repo.
