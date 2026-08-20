// Server-only helpers. Import only from API routes.

export type ExtractedFields = {
  publication: string;
  date: string;
  author: string;
  summary: string;
};

export type SearchResult = {
  title: string;
  url: string;
  snippet: string;
};

export type FetchedArticle = {
  text: string;
  title?: string;
  /** Publish timestamp reported by the page's own metadata, when present — a
   *  hard signal, more reliable than asking the model to guess a date from
   *  prose. ISO-ish string, format varies by source. */
  publishedTime?: string;
};

/**
 * Pulls readable text out of a page via a public reader service, since most
 * publisher sites can't be fetched directly (CORS, JS rendering, etc.).
 * Asks for JSON so we also get the page's own title/publishedTime metadata
 * when the reader found any, instead of only a markdown blob.
 */
export async function fetchArticleText(url: string): Promise<FetchedArticle> {
  const readerUrl = 'https://r.jina.ai/' + url;
  const resp = await fetch(readerUrl, { headers: { Accept: 'application/json' } });
  if (!resp.ok) {
    throw new Error(`Could not retrieve the page (status ${resp.status})`);
  }

  let text = '';
  let title: string | undefined;
  let publishedTime: string | undefined;

  const contentType = resp.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = await resp.json();
    const data = json?.data;
    // The reader can succeed (HTTP 200 from Jina) while the underlying page
    // itself was a dead link (data.httpStatus reflects the ORIGIN site's
    // status, e.g. 404). Catching that here matters: without it, a 404's
    // generic "page not found" shell gets sent to OpenAI as if it were the
    // article, and the model can produce a plausible-sounding summary from
    // its own general knowledge of the story instead of the real page —
    // filing an entry that looks legitimate but was never actually read.
    const originStatus = data?.httpStatus;
    if (typeof originStatus === 'number' && originStatus >= 400) {
      throw new Error(`The article page itself returned an error (status ${originStatus}) — the link may be dead or moved.`);
    }
    text = (typeof data === 'string' ? data : data?.content) || '';
    title = data?.title || undefined;
    publishedTime = data?.publishedTime || undefined;
  } else {
    text = await resp.text();
  }

  if (!text || text.trim().length < 40) {
    throw new Error('Retrieved page had no readable content');
  }
  return { text, title, publishedTime };
}

/**
 * The model only ever sees a slice of the article, not the whole thing.
 * Some sites' reader-converted text is 30-40KB of nav/menu/ad boilerplate
 * BEFORE the actual headline even appears — a blind "first N characters"
 * slice can be 100% junk with the real article (and its byline) sitting
 * entirely in the omitted middle. Anchor the slice to where the headline
 * actually starts (using the page's own title, when we have it) so the
 * budget is spent on the article, not the nav menu. Still send a small
 * head lead-in (site name / dateline can precede the headline) and a tail
 * (author bio boxes often sit at the very end).
 */
function budgetContent(
  text: string,
  title: string | undefined,
  headChars = 11000,
  tailChars = 3000
): string {
  let body = text;
  if (title) {
    const anchor = title.slice(0, Math.min(40, title.length));
    const idx = text.indexOf(anchor);
    if (idx > 200) {
      // Keep a little of what precedes the headline (site name, dateline)
      // but drop the bulk of the nav/menu junk before it.
      body = text.slice(idx - 200);
    }
  }
  if (body.length <= headChars + tailChars) return body;
  const head = body.slice(0, headChars);
  const tail = body.slice(-tailChars);
  return `${head}\n\n[... middle of article omitted for length ...]\n\n${tail}`;
}

/**
 * Sends article text to OpenAI and asks for structured metadata about
 * coverage of Gurucharan Das / the Centre for Civil Society (CCS).
 */
export async function extractFields(
  url: string,
  articleText: string,
  hints: { title?: string; publishedTime?: string } = {}
): Promise<ExtractedFields> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('Server is missing the OPENAI_API_KEY environment variable.');
  }

  const hintLines = [
    hints.title ? `Page title (from site metadata): ${hints.title}` : null,
    hints.publishedTime ? `Published time (from site metadata): ${hints.publishedTime}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-5.5',
      reasoning_effort: 'medium',
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'extracted_fields',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              publication: { type: 'string' },
              date: { type: 'string' },
              author: { type: 'string' },
              summary: { type: 'string' },
            },
            required: ['publication', 'date', 'author', 'summary'],
            additionalProperties: false,
          },
        },
      },
      messages: [
        {
          role: 'system',
          content: [
            'You extract structured metadata from press coverage, articles, or blog posts about Gurucharan Das and/or the Centre for Civil Society (CCS).',
            '',
            'Field-specific guidance:',
            '- publication: the journal, newspaper, website, or house name (e.g. "The Times of India", "CCS Blog"). Use "Unknown" only if truly undeterminable.',
            '- date: publication date, prefer YYYY-MM-DD. If a "Published time" hint is given below, trust it over any date you infer from the prose. If only a year or month is known, give your best partial guess. Use "Unknown" only as a last resort.',
            '- author: the byline. This is the field most often missed, so check thoroughly and don\'t pattern-match on exact wording — publishers each phrase their byline label differently ("By", "Written by", "Published By -", "Author:", "Posted by", "Text:", or no label at all, just a name). Instead, look for the SHAPE of a byline:',
            '  * A personal name (plain text or a hyperlink to what looks like an author/profile page — URLs containing "/author/", "/profile/", "/writer/" etc. are a strong signal) sitting near the headline and/or right next to the publish date/timestamp. Whatever word or punctuation comes before that name ("By", "Published By -", a colon, or nothing at all), the name itself is the author — don\'t require an exact label phrase to match.',
            '  * A wire-agency dateline embedded in the first sentence, e.g. "New Delhi, Aug 8 (PTI)" or "(ANI)" / "(IANS)" / "(Reuters)" / "(AFP)". If no individual is named this way, use the agency itself as the author (e.g. "PTI").',
            '  * If the publication itself IS a wire agency (e.g. publication is "Press Trust of India", "PTI", "ANI", "IANS", "Reuters") and no individual byline is found anywhere, use the agency\'s own name as the author instead of "Unknown" — a wire agency\'s own site rarely re-tags its own copy with its own name inline, but it is still the credited source.',
            '  * An author bio box or "About the author" section near the END of the piece — the article text you\'re given may include both the start and the end of the page, so check both, not just the top.',
            '  * A named editor/curator credit ("Edited by NAME") if no writer byline exists.',
            '  Only use "Unknown" if you\'ve checked all of the above and genuinely find no name or agency credited anywhere.',
            '- summary: 2-4 sentences summarizing the piece, focused on what it covers regarding Gurucharan Das and/or CCS.',
          ].join('\n'),
        },
        {
          role: 'user',
          content: `URL: ${url}${hintLines ? `\n${hintLines}` : ''}\n\nPage content:\n${budgetContent(articleText, hints.title)}`,
        },
      ],
    }),
  });

  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    if (resp.status === 401) {
      throw new Error('OpenAI rejected the API key configured on the server.');
    }
    throw new Error(`OpenAI request failed (${resp.status}): ${errBody.slice(0, 200)}`);
  }

  const data = await resp.json();
  let content: string | undefined = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('OpenAI returned an empty response');
  }
  content = content
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/, '')
    .replace(/```\s*$/, '')
    .trim();

  let parsed: ExtractedFields;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('Could not parse the extracted fields as JSON');
  }

  // Deterministic fallback, not left to the model's discretion: if no
  // individual byline was found but the publication itself is a wire
  // agency, credit the agency rather than leaving "Unknown" — a wire
  // agency's own site rarely re-tags its own copy with its own name inline.
  if (parsed.author === 'Unknown' && parsed.publication) {
    const agency = matchWireAgency(parsed.publication);
    if (agency) parsed.author = agency;
  }

  return parsed;
}

const WIRE_AGENCY_ALIASES: Record<string, string> = {
  'press trust of india': 'PTI',
  pti: 'PTI',
  'asian news international': 'ANI',
  ani: 'ANI',
  'indo-asian news service': 'IANS',
  ians: 'IANS',
  reuters: 'Reuters',
  'agence france-presse': 'AFP',
  afp: 'AFP',
  'associated press': 'AP',
};

function matchWireAgency(publication: string): string | null {
  const key = publication.trim().toLowerCase();
  return WIRE_AGENCY_ALIASES[key] || null;
}

/**
 * Runs a live web search via OpenAI's web_search tool (Responses API) and
 * returns the grounded sources it cites. Unlike scraping a search engine's
 * result page, the URLs here come from the tool's own citation metadata, so
 * they're real pages the model actually found — not text it could hallucinate.
 */
export async function searchCoverage(query: string): Promise<SearchResult[]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('Server is missing the OPENAI_API_KEY environment variable.');
  }

  const resp = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-5.5',
      tools: [{ type: 'web_search' }],
      input: `Search the web for recent press coverage, articles, or blog posts that mention "${query}" in the context of Gurucharan Das and/or the Centre for Civil Society (CCS). List the distinct pages you find.`,
    }),
  });

  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    if (resp.status === 401) {
      throw new Error('OpenAI rejected the API key configured on the server.');
    }
    throw new Error(`OpenAI web search failed (${resp.status}): ${errBody.slice(0, 200)}`);
  }

  const data = await resp.json();
  const output: any[] = data?.output || [];

  const results: SearchResult[] = [];
  const seen = new Set<string>();
  for (const item of output) {
    if (item?.type !== 'message') continue;
    for (const part of item.content || []) {
      const text: string = part?.text || '';
      for (const ann of part?.annotations || []) {
        if (ann?.type !== 'url_citation' || !ann.url) continue;
        if (seen.has(ann.url)) continue;
        seen.add(ann.url);
        const snippet =
          typeof ann.start_index === 'number' && typeof ann.end_index === 'number'
            ? text.slice(ann.start_index, ann.end_index).trim()
            : '';
        results.push({ title: ann.title || ann.url, url: ann.url, snippet });
      }
    }
  }
  return results;
}
