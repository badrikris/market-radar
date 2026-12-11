/** Configurable web search. Used selectively (cost ladder): RSS and official APIs come first. */

export interface SearchResult {
  url: string;
  title: string;
  snippet: string;
  publishedAt: Date | null;
  source: string | null;
}

export interface SearchProvider {
  readonly name: string;
  search(query: string, opts: { days: number; maxResults: number }): Promise<SearchResult[]>;
}

export class TavilySearch implements SearchProvider {
  readonly name = "tavily";
  constructor(private apiKey: string) {}
  async search(query: string, opts: { days: number; maxResults: number }) {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ query, topic: "news", days: opts.days, max_results: opts.maxResults, include_answer: false, include_raw_content: false }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`Tavily search failed: HTTP ${res.status}`);
    const j = (await res.json()) as { results?: { url: string; title: string; content?: string; published_date?: string }[] };
    return (j.results ?? []).map((r) => ({ url: r.url, title: r.title, snippet: r.content ?? "", publishedAt: r.published_date ? new Date(r.published_date) : null, source: null }));
  }
}

export class BraveSearch implements SearchProvider {
  readonly name = "brave";
  constructor(private apiKey: string) {}
  async search(query: string, opts: { days: number; maxResults: number }) {
    const freshness = opts.days <= 1 ? "pd" : opts.days <= 7 ? "pw" : "pm";
    const url = `https://api.search.brave.com/res/v1/news/search?q=${encodeURIComponent(query)}&count=${opts.maxResults}&freshness=${freshness}`;
    const res = await fetch(url, { headers: { accept: "application/json", "x-subscription-token": this.apiKey }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`Brave search failed: HTTP ${res.status}`);
    const j = (await res.json()) as { results?: { url: string; title: string; description?: string; page_age?: string; meta_url?: { hostname?: string } }[] };
    return (j.results ?? []).map((r) => ({ url: r.url, title: r.title, snippet: r.description ?? "", publishedAt: r.page_age ? new Date(r.page_age) : null, source: r.meta_url?.hostname ?? null }));
  }
}

export function resolveSearch(provider: "tavily" | "brave" | "none", env: NodeJS.ProcessEnv = process.env): { search: SearchProvider | null; missing: string[] } {
  if (provider === "tavily") return env.TAVILY_API_KEY ? { search: new TavilySearch(env.TAVILY_API_KEY), missing: [] } : { search: null, missing: ["TAVILY_API_KEY"] };
  if (provider === "brave") return env.BRAVE_SEARCH_API_KEY ? { search: new BraveSearch(env.BRAVE_SEARCH_API_KEY), missing: [] } : { search: null, missing: ["BRAVE_SEARCH_API_KEY"] };
  return { search: null, missing: [] };
}
