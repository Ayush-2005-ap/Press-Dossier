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

/**
 * Pulls readable text out of a page via a public reader service, since most
 * publisher sites can't be fetched directly (CORS, JS rendering, etc.).
 */
export async function fetchArticleText(url: string): Promise<string> {
  const readerUrl = 'https://r.jina.ai/' + url;
  const resp = await fetch(readerUrl);
  if (!resp.ok) {
    throw new Error(`Could not retrieve the page (status ${resp.status})`);
  }
  const text = await resp.text();
  if (!text || text.trim().length < 40) {
    throw new Error('Retrieved page had no readable content');
  }
  return text;
}

/**
 * Sends article text to OpenAI and asks for structured metadata about
 * coverage of Gurucharan Das / the Centre for Civil Society (CCS).
 */
export async function extractFields(
  url: string,
  articleText: string
): Promise<ExtractedFields> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('Server is missing the OPENAI_API_KEY environment variable.');
  }

  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            'You extract structured metadata from press coverage, articles, or blog posts about Gurucharan Das and/or the Centre for Civil Society (CCS). Respond with ONLY raw JSON, no markdown code fences, no commentary. Schema: {"publication": string (the journal, newspaper, website, or house name — e.g. "The Times of India", "CCS Blog"; use "Unknown" if not determinable), "date": string (publication date, prefer YYYY-MM-DD; if only a year or month is known give your best partial guess; use "Unknown" if not found), "author": string (byline; use "Unknown" if not found), "summary": string (2-4 sentences summarizing the piece, focused on what it covers regarding Gurucharan Das and/or CCS)}',
        },
        {
          role: 'user',
          content: `URL: ${url}\n\nPage content:\n${articleText.slice(0, 9000)}`,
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

  try {
    return JSON.parse(content);
  } catch {
    throw new Error('Could not parse the extracted fields as JSON');
  }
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
