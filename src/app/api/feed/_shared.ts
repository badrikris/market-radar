import { z } from "zod";
import { HttpError } from "@/lib/api";
import type { FeedFilters } from "@/lib/feed/service";
import { safeExternalHref } from "@/lib/security/url-safety";

/** Service functions signal "not found" etc. with a numeric status on the error; map those to HTTP errors. */
export async function svc<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    const status = (e as { status?: unknown })?.status;
    if (typeof status === "number" && status >= 400 && status < 500) throw new HttpError(status, (e as Error).message);
    throw e;
  }
}

export const Uuid = z.string().uuid();

export function signalId(params: { id?: string }): string {
  const r = Uuid.safeParse(params.id);
  if (!r.success) throw new HttpError(400, "Invalid signal id");
  return r.data;
}

const isoDate = z.string().max(40).refine((s) => !isNaN(new Date(s).getTime()), "Invalid date");
const short = z.string().trim().min(1).max(200);

const FiltersSchema = z.object({
  q: z.string().trim().max(300).optional(),
  organisation: short.optional(),
  source: short.optional(),
  category: short.optional(),
  theme: short.optional(),
  technology: short.optional(),
  stage: short.optional(),
  industry: short.optional(),
  importance: z.enum(["high", "medium"]).optional(),
  status: z.enum(["unread", "opened", "read", "dismissed"]).optional(),
  saved: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  publishedFrom: isoDate.optional(),
  publishedTo: isoDate.optional(),
  discoveredFrom: isoDate.optional(),
  discoveredTo: isoDate.optional(),
});

/** Parses archive/search filters from the query string; empty values are ignored. */
export function parseFilters(sp: URLSearchParams): FeedFilters {
  const raw: Record<string, string> = {};
  for (const k of Object.keys(FiltersSchema.shape)) {
    const v = sp.get(k);
    if (v != null && v.trim() !== "") raw[k] = v;
  }
  const f = FiltersSchema.parse(raw);
  return { ...f, saved: f.saved || undefined };
}

/** External links leave the server only after passing safeExternalHref; anything else is dropped. */
export function safeCard<T extends { sourceUrl: string; relatedSources: { url: string }[]; supportingEvidence: unknown }>(c: T): T {
  return {
    ...c,
    sourceUrl: safeExternalHref(c.sourceUrl) ?? "",
    relatedSources: c.relatedSources.map((r) => ({ ...r, url: safeExternalHref(r.url) ?? "" })).filter((r) => r.url),
    supportingEvidence: safeEvidence(c.supportingEvidence),
  };
}

type Claim = { claim?: unknown; status?: unknown; quote?: unknown; sources?: { url?: unknown; name?: unknown }[] };

/** Researcher output: {claims: [{claim, status, quote, sources: [{url, name}]}], contradictions, primarySourceFound, notes}. */
function safeEvidence(ev: unknown): unknown {
  if (!ev || typeof ev !== "object" || Array.isArray(ev)) return null;
  const e = ev as { claims?: Claim[]; contradictions?: unknown; primarySourceFound?: unknown; notes?: unknown };
  return {
    claims: (Array.isArray(e.claims) ? e.claims : []).map((c) => ({
      claim: String(c.claim ?? ""),
      status: String(c.status ?? "unverified"),
      quote: typeof c.quote === "string" ? c.quote : null,
      sources: (Array.isArray(c.sources) ? c.sources : []).map((s) => ({ url: safeExternalHref(String(s?.url ?? "")), name: String(s?.name ?? "") })).filter((s) => s.url),
    })),
    contradictions: Array.isArray(e.contradictions) ? e.contradictions.map(String) : [],
    primarySourceFound: !!e.primarySourceFound,
    notes: typeof e.notes === "string" ? e.notes : null,
  };
}

export const safeCards = <T extends Parameters<typeof safeCard>[0]>(items: T[]) => items.map(safeCard);
