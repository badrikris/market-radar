import { checkUrlSafe } from "@/lib/security/url-safety";
import { robotsAllows } from "./robots";

export interface FetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  accept?: string;
  etag?: string | null;
  lastModified?: string | null;
  retries?: number;
  method?: "GET" | "HEAD";
  /** Skip the robots.txt check (only for the robots.txt request itself). */
  skipRobots?: boolean;
}

export interface FetchResult {
  ok: boolean;
  status: number;
  url: string; // final URL after redirects
  contentType: string | null;
  body: string;
  etag: string | null;
  lastModified: string | null;
  notModified: boolean;
  error?: string;
}

export type FetchFn = (url: string, opts?: FetchOptions) => Promise<FetchResult>;

const USER_AGENT = process.env.FETCH_USER_AGENT ?? "MarketRadarBot/1.0 (+market intelligence; honours robots.txt)";

const lastHit = new Map<string, number>();

async function politeDelay(host: string, minGapMs: number) {
  const prev = lastHit.get(host) ?? 0;
  const wait = prev + minGapMs - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHit.set(host, Date.now());
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Exponential backoff with jitter. */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, retries = 2, baseMs = 500, shouldRetry: (e: unknown) => boolean = () => true): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      lastErr = e;
      if (attempt === retries || !shouldRetry(e)) break;
      await sleep(baseMs * 2 ** attempt + Math.random() * baseMs);
    }
  }
  throw lastErr;
}

class RetryableError extends Error {}

/**
 * Safe HTTP fetch: SSRF checks on every redirect hop, timeouts, a size cap, conditional requests,
 * per-host politeness delay and retry with backoff on 429/5xx/network errors.
 */
export function createFetcher(perHostDelayMs = 1000): FetchFn {
  const robotsFetch = async (u: string) => {
    const r = await fetcher(u, { skipRobots: true, retries: 0, timeoutMs: 8000, maxBytes: 500_000, accept: "text/plain" });
    return r.status ? { status: r.status, body: r.body } : null;
  };
  const fetcher: FetchFn = async (rawUrl, opts = {}) => {
    const timeoutMs = opts.timeoutMs ?? 15000;
    const maxBytes = opts.maxBytes ?? 3_000_000;
    try {
      return await withRetry(
        async () => {
          let url = rawUrl;
          for (let hop = 0; hop < 5; hop++) {
            const check = await checkUrlSafe(url);
            if (!check.ok) return failure(url, 0, `blocked: ${check.reason}`);
            if (!opts.skipRobots && process.env.RESPECT_ROBOTS_TXT !== "false" && !(await robotsAllows(check.url, robotsFetch))) {
              return failure(url, 0, "blocked: disallowed by robots.txt");
            }
            await politeDelay(check.url.hostname, perHostDelayMs);
            const headers: Record<string, string> = { "user-agent": USER_AGENT, accept: opts.accept ?? "*/*" };
            if (opts.etag) headers["if-none-match"] = opts.etag;
            if (opts.lastModified) headers["if-modified-since"] = opts.lastModified;
            const res = await fetch(url, { method: opts.method ?? "GET", headers, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
            if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
              url = new URL(res.headers.get("location")!, url).toString();
              continue;
            }
            if (res.status === 429 || res.status >= 500) throw new RetryableError(`HTTP ${res.status}`);
            const base = { status: res.status, url, contentType: res.headers.get("content-type"), etag: res.headers.get("etag"), lastModified: res.headers.get("last-modified") };
            if (res.status === 304) return { ...base, ok: true, body: "", notModified: true };
            if (!res.ok) return { ...base, ok: false, body: "", notModified: false, error: `HTTP ${res.status}` };
            if (opts.method === "HEAD") return { ...base, ok: true, body: "", notModified: false };
            const body = await readCapped(res, maxBytes);
            return { ...base, ok: true, body, notModified: false };
          }
          return failure(url, 0, "too many redirects");
        },
        opts.retries ?? 2,
        800,
        (e) => e instanceof RetryableError || (e as Error)?.name === "TimeoutError" || (e as Error)?.name === "TypeError",
      );
    } catch (e) {
      return failure(rawUrl, 0, (e as Error).message || String(e));
    }
  };
  return fetcher;
}

function failure(url: string, status: number, error: string): FetchResult {
  return { ok: false, status, url, contentType: null, body: "", etag: null, lastModified: null, notModified: false, error };
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
}
