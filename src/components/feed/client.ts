"use client";
import type { FeedCard } from "@/lib/feed/service";

export type { FeedCard };
export type ArchiveMode = "on_open" | "on_mark_read" | "on_confirm";
export type SessionTab = "for_you" | "latest" | "following";
export type ListTab = "saved" | "archive";
export type Tab = SessionTab | ListTab | "search";

export const SESSION_TABS: SessionTab[] = ["for_you", "latest", "following"];
export const isSessionTab = (t: string): t is SessionTab => (SESSION_TABS as string[]).includes(t);

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** JSON fetch helper for same-origin API routes. Throws ApiError with the server's message on failure. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init.signal,
    cache: "no-store",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (json as { error?: string }).error ?? `Request failed (${res.status})`);
  return json as T;
}

export const imgSrc = (url: string) => `/api/img?u=${encodeURIComponent(url)}`;

/** Client-side mirror of safeExternalHref: only http(s) links without credentials are rendered. */
export function safeHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export interface SidebarData {
  trendingThemes: { slug: string; name: string; count: number }[];
  companies: { name: string; count: number }[];
  technologies: { name: string; count: number; previous: number }[];
  recommended: { kind: "organisation" | "theme"; value: string; label: string; reason: string }[];
  discovery: { id: string; headline: string; sourceName: string; sourceUrl: string; reason: string } | null;
  today: { read: number; opened: number; saved: number };
  follows: { organisation: string[]; theme: { slug: string; name: string }[]; technology: string[] };
  unread: number;
}

export interface FeedStatus {
  lastSuccessAt: string | null;
  running: boolean;
  nextRunAt: string | null;
  timezone: string;
  aiConfigured: boolean;
  isAdmin: boolean;
}

export interface Evidence {
  claims: { claim: string; status: string; quote: string | null; sources: { url: string; name: string }[] }[];
  contradictions: string[];
  primarySourceFound: boolean;
  notes: string | null;
}

export interface SignalDetail {
  card: FeedCard;
  annotations: { id: string; kind: string; content: string; created_at: string }[];
  versions: { version: number; revision: number; material: boolean; change_summary: string | null; created_at: string }[];
  opportunities: { id: string; name: string; status: string; evidence_level: number }[];
  articles: { url: string; source_name: string; published_at: string | null; is_syndicated: boolean }[];
}

/** Questions from the spec used when the pipeline produced none (e.g. AI not configured). */
export const DEFAULT_THINK_FURTHER = [
  "What customer problem could this create or solve?",
  "Who is most affected: authors, editors, publishers, societies, institutions or readers?",
  "Is this a one-off development or part of a broader pattern?",
  "What would need to be true for this to matter to TNQ Tech?",
  "What evidence would change your mind?",
];
