'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

type Entry = {
  id: string;
  url: string;
  publication: string;
  date: string;
  author: string;
  summary: string;
  added_at: string;
};

type DiscoverResult = {
  title: string;
  url: string;
  snippet: string;
  alreadyFiled: boolean;
};

type StatusType = 'info' | 'error' | 'success' | '';

function escapeUnsafeChars(str: string) {
  // React already escapes text content; this just guards against odd input for display.
  return str == null ? '' : String(str);
}

function parseDateSafe(d: string): number | null {
  const t = Date.parse(d);
  return isNaN(t) ? null : t;
}

function hostnameOf(url: string) {
  try {
    return new URL(url).hostname.replace('www.', '');
  } catch {
    return url;
  }
}

export default function Home() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loadingEntries, setLoadingEntries] = useState(true);

  const [urlInput, setUrlInput] = useState('');
  const [filing, setFiling] = useState(false);
  const [status, setStatus] = useState<{ msg: string; type: StatusType }>({ msg: '', type: '' });

  const [showFallback, setShowFallback] = useState(false);
  const [manualText, setManualText] = useState('');
  const [retrying, setRetrying] = useState(false);
  const lastFailedUrl = useRef('');

  const [discoverQuery, setDiscoverQuery] = useState('Centre for Civil Society CCS Gurucharan Das');
  const [discovering, setDiscovering] = useState(false);
  const [discoverStatus, setDiscoverStatus] = useState<{ msg: string; type: StatusType }>({ msg: '', type: '' });
  const [discoverResults, setDiscoverResults] = useState<DiscoverResult[]>([]);
  const [addingUrl, setAddingUrl] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState('filed-desc');
  const [quickRange, setQuickRange] = useState('all');

  async function loadEntries() {
    setLoadingEntries(true);
    try {
      const resp = await fetch('/api/entries');
      const data = await resp.json();
      if (resp.ok) setEntries(data.entries || []);
    } catch {
      // leave whatever was already loaded
    } finally {
      setLoadingEntries(false);
    }
  }

  useEffect(() => {
    loadEntries();
  }, []);

  function isAlreadyFiled(url: string) {
    return entries.some((e) => e.url === url);
  }

  async function handleFetchAndFile() {
    setStatus({ msg: '', type: '' });
    const url = urlInput.trim();
    if (!url) {
      setStatus({ msg: 'Paste a URL first.', type: 'error' });
      return;
    }
    if (isAlreadyFiled(url)) {
      setStatus({ msg: 'This URL is already in the archive.', type: 'error' });
      return;
    }
    setShowFallback(false);
    setFiling(true);
    try {
      const resp = await fetch('/api/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        if (data.needsManualText) {
          lastFailedUrl.current = url;
          setShowFallback(true);
          setStatus({
            msg: `Auto-fetch failed for this page (${data.error}). Paste the article text below and click "Extract from Pasted Text".`,
            type: 'error',
          });
        } else {
          setStatus({ msg: data.error || 'Something went wrong.', type: 'error' });
        }
        return;
      }
      setEntries((prev) => [data.entry, ...prev]);
      setUrlInput('');
      setStatus({ msg: `Filed: ${data.entry.publication || 'Unknown publication'}.`, type: 'success' });
    } catch (e: any) {
      setStatus({ msg: e.message || 'Network error.', type: 'error' });
    } finally {
      setFiling(false);
    }
  }

  async function handleRetryWithText() {
    setStatus({ msg: '', type: '' });
    const url = lastFailedUrl.current || urlInput.trim();
    const text = manualText.trim();
    if (!url) {
      setStatus({ msg: 'The URL field is empty — add the link too.', type: 'error' });
      return;
    }
    if (!text || text.length < 40) {
      setStatus({ msg: 'Paste more of the article text — that looked too short.', type: 'error' });
      return;
    }
    setRetrying(true);
    try {
      const resp = await fetch('/api/file-with-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, text }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setStatus({ msg: data.error || 'Something went wrong.', type: 'error' });
        return;
      }
      setEntries((prev) => [data.entry, ...prev]);
      setUrlInput('');
      setManualText('');
      setShowFallback(false);
      setStatus({ msg: `Filed: ${data.entry.publication || 'Unknown publication'}.`, type: 'success' });
    } catch (e: any) {
      setStatus({ msg: e.message || 'Network error.', type: 'error' });
    } finally {
      setRetrying(false);
    }
  }

  async function handleDiscover() {
    setDiscoverStatus({ msg: '', type: '' });
    const q = discoverQuery.trim();
    if (!q) {
      setDiscoverStatus({ msg: 'Enter a keyword to search for.', type: 'error' });
      return;
    }
    setDiscovering(true);
    setDiscoverResults([]);
    try {
      const resp = await fetch('/api/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setDiscoverStatus({ msg: data.error || 'Search failed.', type: 'error' });
        return;
      }
      const results: DiscoverResult[] = data.results || [];
      if (results.length === 0) {
        setDiscoverStatus({ msg: 'No results came back for that search. Try different keywords.', type: 'error' });
      } else {
        setDiscoverResults(results);
        setDiscoverStatus({ msg: `${results.length} result(s) found. Review and add the ones worth tracking.`, type: 'success' });
      }
    } catch (e: any) {
      setDiscoverStatus({ msg: e.message || 'Network error.', type: 'error' });
    } finally {
      setDiscovering(false);
    }
  }

  async function handleAddDiscovered(item: DiscoverResult) {
    if (isAlreadyFiled(item.url)) {
      setDiscoverStatus({ msg: 'That one is already filed.', type: 'error' });
      return;
    }
    setAddingUrl(item.url);
    try {
      const resp = await fetch('/api/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: item.url }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setDiscoverStatus({ msg: `Could not file "${item.title || item.url}": ${data.error || 'error'}`, type: 'error' });
        return;
      }
      setEntries((prev) => [data.entry, ...prev]);
      setDiscoverResults((prev) =>
        prev.map((r) => (r.url === item.url ? { ...r, alreadyFiled: true } : r))
      );
      setDiscoverStatus({ msg: `Added: ${data.entry.publication || item.url}`, type: 'success' });
    } catch (e: any) {
      setDiscoverStatus({ msg: e.message || 'Network error.', type: 'error' });
    } finally {
      setAddingUrl(null);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Remove this clipping from the shared archive?')) return;
    const prev = entries;
    setEntries((cur) => cur.filter((e) => e.id !== id));
    try {
      const resp = await fetch(`/api/entries/${id}`, { method: 'DELETE' });
      if (!resp.ok) throw new Error('Delete failed');
    } catch {
      setEntries(prev); // roll back on failure
    }
  }

  const filteredSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = entries.filter((e) => {
      if (quickRange === 'all') return true;
      const days = parseInt(quickRange, 10);
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      return new Date(e.added_at).getTime() >= cutoff;
    });
    if (q) {
      list = list.filter((e) =>
        `${e.publication} ${e.author} ${e.summary} ${e.date}`.toLowerCase().includes(q)
      );
    }
    const arr = list.slice();
    if (sortMode === 'filed-desc') arr.sort((a, b) => new Date(b.added_at).getTime() - new Date(a.added_at).getTime());
    else if (sortMode === 'filed-asc') arr.sort((a, b) => new Date(a.added_at).getTime() - new Date(b.added_at).getTime());
    else if (sortMode === 'pub-az') arr.sort((a, b) => a.publication.localeCompare(b.publication));
    else if (sortMode === 'pubdate-desc' || sortMode === 'pubdate-asc') {
      const withDate = arr.filter((e) => parseDateSafe(e.date) !== null);
      const withoutDate = arr.filter((e) => parseDateSafe(e.date) === null);
      withDate.sort((a, b) => {
        const av = parseDateSafe(a.date)!;
        const bv = parseDateSafe(b.date)!;
        return sortMode === 'pubdate-desc' ? bv - av : av - bv;
      });
      return withDate.concat(withoutDate);
    }
    return arr;
  }, [entries, searchQuery, sortMode, quickRange]);

  return (
    <div className="wrap">
      <div className="masthead">
        <div>
          <div className="eyebrow">Clippings Register · No. 001</div>
          <h1>Press Dossier</h1>
          <div className="eyebrow" style={{ color: 'var(--forest)', marginTop: 4 }}>
            Coverage of Centre for Civil Society
          </div>
        </div>
        <div className="meta-right">
          SHARED TEAM ARCHIVE
          <br />
          {loadingEntries ? 'Loading…' : `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} on file`}
        </div>
      </div>

      <div className="section-label">File a new clipping</div>
      <div className="slip">
        <div className="slip-row">
          <div className="field" style={{ flex: 2 }}>
            <label htmlFor="url-input">Publication URL</label>
            <input
              type="text"
              id="url-input"
              placeholder="https://example.com/article-about-ccs"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleFetchAndFile()}
            />
          </div>
          <div className="field" style={{ flex: '0 0 auto', minWidth: 160, alignSelf: 'flex-end' }}>
            <button className="btn-primary" style={{ width: '100%' }} onClick={handleFetchAndFile} disabled={filing}>
              {filing ? (<><span className="spinner" />Working…</>) : 'Fetch & File'}
            </button>
          </div>
        </div>

        {showFallback && (
          <div className="fallback-paste show">
            <div className="field">
              <label htmlFor="manual-text">Auto-fetch didn&apos;t work — paste the article text here</label>
              <textarea
                id="manual-text"
                placeholder="Paste the body of the article/post/coverage here…"
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
              />
            </div>
            <div style={{ marginTop: 10 }}>
              <button className="btn-primary" onClick={handleRetryWithText} disabled={retrying}>
                {retrying ? (<><span className="spinner" />Extracting…</>) : 'Extract from Pasted Text'}
              </button>
            </div>
          </div>
        )}

        {status.msg && <div className={`status show ${status.type}`}>{escapeUnsafeChars(status.msg)}</div>}
      </div>

      <div className="section-label">Discover new coverage</div>
      <div className="slip">
        <div className="slip-row">
          <div className="field" style={{ flex: 2 }}>
            <label htmlFor="discover-query">Search the web for this keyword</label>
            <input
              type="text"
              id="discover-query"
              value={discoverQuery}
              onChange={(e) => setDiscoverQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleDiscover()}
            />
          </div>
          <div className="field" style={{ flex: '0 0 auto', minWidth: 160, alignSelf: 'flex-end' }}>
            <button className="btn-primary" style={{ width: '100%' }} onClick={handleDiscover} disabled={discovering}>
              {discovering ? (<><span className="spinner" />Searching…</>) : 'Search the Web'}
            </button>
          </div>
        </div>
        <div className="note">
          Runs a live search when you click it — it doesn&apos;t monitor publishers in the background on its own.
          Run it whenever you want to check what&apos;s new.
        </div>
        {discoverStatus.msg && (
          <div className={`status show ${discoverStatus.type}`}>{escapeUnsafeChars(discoverStatus.msg)}</div>
        )}
        {discoverResults.length > 0 && (
          <div style={{ marginTop: 14 }}>
            {discoverResults.map((r) => (
              <div className="discover-item" key={r.url}>
                <div>
                  <div className="discover-item-title">{r.title || r.url}</div>
                  <div className="discover-item-url">{r.url}</div>
                  {r.snippet && <div className="discover-item-snippet">{r.snippet}</div>}
                </div>
                <div className="discover-item-actions">
                  {r.alreadyFiled ? (
                    <span className="badge-filed">Already filed</span>
                  ) : (
                    <button className="btn-ghost" onClick={() => handleAddDiscovered(r)} disabled={addingUrl === r.url}>
                      {addingUrl === r.url ? <span className="spinner" /> : 'Add'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="section-label">Archive</div>
      <div className="toolbar">
        <input
          type="text"
          placeholder="Search by publication, author, or keyword…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <select id="sort-select" value={sortMode} onChange={(e) => setSortMode(e.target.value)}>
          <option value="filed-desc">Newest filed</option>
          <option value="filed-asc">Oldest filed</option>
          <option value="pubdate-desc">Publication date (newest)</option>
          <option value="pubdate-asc">Publication date (oldest)</option>
          <option value="pub-az">Publication A–Z</option>
        </select>
        <div className="chip-group">
          {[
            { key: 'all', label: 'All time' },
            { key: '7', label: 'Last 7 days' },
            { key: '30', label: 'Last 30 days' },
          ].map((c) => (
            <button
              key={c.key}
              className={`chip ${quickRange === c.key ? 'active' : ''}`}
              onClick={() => setQuickRange(c.key)}
            >
              {c.label}
            </button>
          ))}
        </div>
        <span className="count-badge">
          {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
          {(searchQuery || quickRange !== 'all') ? ` · ${filteredSorted.length} shown` : ''}
        </span>
      </div>

      {entries.length === 0 && !loadingEntries && (
        <div className="empty-state">
          <strong>The drawer is empty.</strong>
          File the first clipping above — paste a link and the dossier will pull the publication, date, byline, and a summary automatically.
        </div>
      )}

      {entries.length > 0 && filteredSorted.length === 0 && (
        <div className="empty-state">
          <strong>Nothing matches these filters.</strong>
          Try widening the date range or clearing the search.
        </div>
      )}

      {filteredSorted.length > 0 && (
        <div className="archive">
          {filteredSorted.map((e) => (
            <div className="card" key={e.id}>
              <div className="card-head">
                <div className="card-pub">{e.publication}</div>
                <div className="card-meta-row">
                  <span className="stamp">{e.date}</span>
                  <span>By {e.author}</span>
                </div>
              </div>
              <hr className="card-divider" />
              <div className="card-summary">{e.summary}</div>
              <div className="card-foot">
                <a className="card-link" href={e.url} target="_blank" rel="noopener noreferrer">
                  {hostnameOf(e.url)} ↗
                </a>
                <button className="btn-danger-text" onClick={() => handleDelete(e.id)}>
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
