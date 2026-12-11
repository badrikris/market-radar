import type { Db } from "@/lib/db/types";
import type { AllSettings } from "@/lib/repo/settings";
import type { AiGateway } from "@/lib/ai/gateway";
import type { Embedder } from "@/lib/ai/types";
import type { FetchFn } from "@/lib/ingest/fetcher";
import type { SearchProvider } from "@/lib/search/providers";
import type { ImageCandidate } from "@/lib/ingest/metadata";

export type RunKind = "initial" | "morning" | "evening" | "manual";

export interface RunStats {
  sourcesDiscovered: number;
  sourcesAccessed: number;
  sourcesFailed: number;
  searchCalls: number;
  articlesSeen: number;
  articlesProcessed: number;
  articlesFiltered: number;
  duplicateArticles: number;
  newEvents: number;
  updatedEvents: number;
  materialUpdates: number;
  signalsCreated: number;
  signalsUpdated: number;
  deepResearchTasks: number;
  insightsGenerated: number;
  themesUpdated: number;
  threatsGenerated: number;
  opportunitiesGenerated: number;
  organisationsDiscovered: number;
  injectionAttemptsFlagged: number;
  aiCalls: number;
  aiTokens: number;
  aiCostUsd: number;
  durationMs: number;
  stagesSkipped: string[];
}

export const emptyStats = (): RunStats => ({
  sourcesDiscovered: 0, sourcesAccessed: 0, sourcesFailed: 0, searchCalls: 0, articlesSeen: 0, articlesProcessed: 0,
  articlesFiltered: 0, duplicateArticles: 0, newEvents: 0, updatedEvents: 0, materialUpdates: 0, signalsCreated: 0,
  signalsUpdated: 0, deepResearchTasks: 0, insightsGenerated: 0, themesUpdated: 0, threatsGenerated: 0,
  opportunitiesGenerated: 0, organisationsDiscovered: 0, injectionAttemptsFlagged: 0, aiCalls: 0, aiTokens: 0, aiCostUsd: 0,
  durationMs: 0, stagesSkipped: [],
});

/** A candidate item found by the Scout, before research. */
export interface RawItem {
  sourceId: string | null;
  sourceName: string;
  sourceCategory: string;
  reliability: string;
  url: string;
  title: string;
  description: string;
  content: string;
  publishedAt: Date | null;
  author: string | null;
  images: ImageCandidate[];
  via: "rss" | "search" | "api";
}

export interface RunContext {
  db: Db;
  runId: string;
  kind: RunKind;
  now: Date;
  lookbackFrom: Date;
  settings: AllSettings;
  ai: AiGateway;
  embedder: Embedder;
  fetch: FetchFn;
  search: SearchProvider | null;
  stats: RunStats;
  deadline: number;
  /** Verify thumbnails with HEAD requests (disabled in tests). */
  verifyImages: boolean;
  heartbeat(): Promise<void>;
  step<T>(agent: string, step: string, fn: () => Promise<T>, meta?: { input?: unknown; subjectId?: string | null }): Promise<T>;
  error(agent: string, message: string, detail?: unknown, sourceId?: string | null): Promise<void>;
  /** Adds a line to the run's live progress log. */
  log(level: "info" | "warn" | "error", stage: string, message: string, data?: unknown): Promise<void>;
  /** Updates the live progress shown in the admin view (written with the next heartbeat). */
  progress(stage: string, label: string, done?: number, total?: number): void;
  timeLeft(): boolean;
}
