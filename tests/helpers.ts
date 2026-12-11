import { createDb } from "@/lib/db/factory";
import type { Db } from "@/lib/db/types";
import { seedDefaults } from "@/lib/config/seed";
import { setSetting } from "@/lib/repo/settings";
import { DEFAULT_SETTINGS } from "@/lib/config/defaults";
import type { FetchFn, FetchResult } from "@/lib/ingest/fetcher";
import type { AiProvider, StructuredRequest } from "@/lib/ai/types";
import { LocalEmbedder } from "@/lib/ai/embeddings";
import { registerUser } from "@/lib/auth/users";
import type { RunDeps } from "@/lib/pipeline/runner";

export async function testDb(opts: { seed?: boolean } = {}): Promise<Db> {
  const db = await createDb({ pgliteDir: "memory://" });
  if (opts.seed !== false) {
    await seedDefaults(db);
    // Tests use only the sources they register explicitly.
    await db.query("update sources set active = false");
    await setSetting(db, "ai", { ...DEFAULT_SETTINGS.ai, provider: "none" });
    await setSetting(db, "search", { provider: "none", queriesPerOrganisation: 0 });
  }
  return db;
}

export async function addFeed(db: Db, name: string, url: string, reliability = "high", category = "publishing") {
  const r = await db.query<{ id: string }>("insert into sources(name, kind, url, category, reliability) values ($1,'rss',$2,$3,$4) returning id", [name, url, category, reliability]);
  return r.rows[0].id;
}

export type Route = { status?: number; body?: string; contentType?: string; throws?: boolean };

/** In-memory HTTP: no network in tests. Unknown URLs return 404. */
export function fakeFetch(routes: Record<string, Route | (() => Route)>): FetchFn & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (url: string, opts?: { method?: string }) => {
    calls.push(`${opts?.method ?? "GET"} ${url}`);
    const r0 = routes[url];
    const r = typeof r0 === "function" ? r0() : r0;
    if (!r) return { ok: false, status: 404, url, contentType: null, body: "", etag: null, lastModified: null, notModified: false, error: "HTTP 404" } satisfies FetchResult;
    if (r.throws) return { ok: false, status: 0, url, contentType: null, body: "", etag: null, lastModified: null, notModified: false, error: "network error" };
    const status = r.status ?? 200;
    return { ok: status < 400, status, url, contentType: r.contentType ?? "text/html", body: r.body ?? "", etag: null, lastModified: null, notModified: false, error: status >= 400 ? `HTTP ${status}` : undefined };
  }) as FetchFn & { calls: string[] };
  fn.calls = calls;
  return fn;
}

export function rss(items: { title: string; link: string; description?: string; pubDate?: string; image?: string; content?: string }[]) {
  return `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Test</title>
${items.map((i) => `<item><title>${i.title}</title><link>${i.link}</link><description>${i.description ?? ""}</description>${i.content ? `<content:encoded><![CDATA[${i.content}]]></content:encoded>` : ""}<pubDate>${i.pubDate ?? new Date().toUTCString()}</pubDate>${i.image ? `<media:content url="${i.image}" medium="image" width="1200" height="630"/>` : ""}</item>`).join("\n")}
</channel></rss>`;
}

export const longText = (s: string) => `${s} ${"The announcement describes the product, its customers, and the workflow it supports in detail. ".repeat(12)}`;

export function deps(fetch: FetchFn, extra: Partial<RunDeps> = {}): RunDeps {
  return { fetch, provider: null, embedder: new LocalEmbedder(), search: null, verifyImages: false, telegram: null, heartbeatMs: 0, ...extra };
}

export async function makeUser(db: Db, email: string, role: "admin" | "user" = "user") {
  const u = await registerUser(db, { email, name: email.split("@")[0], password: "correct horse battery staple" }, { ADMIN_EMAILS: role === "admin" ? email : "nobody@example.com" } as unknown as NodeJS.ProcessEnv);
  return u;
}

/** Scripted AI provider for agent tests. Handlers are matched by request label. */
export function fakeProvider(handlers: Record<string, (req: StructuredRequest<unknown>) => unknown>): AiProvider & { calls: string[] } {
  const calls: string[] = [];
  return {
    name: "fake",
    calls,
    async generate<T>(req: StructuredRequest<T>) {
      calls.push(req.label);
      const h = handlers[req.label];
      if (!h) throw new Error(`No fake handler for ${req.label}`);
      return { data: req.schema.parse(h(req as StructuredRequest<unknown>)), model: "fake-model", usage: { inputTokens: 100, outputTokens: 50 } };
    },
  };
}
