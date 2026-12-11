import { checkUrlSyntax, isSafeImageType } from "@/lib/security/url-safety";
import type { FetchFn } from "./fetcher";
import { isJunkImage, type ImageCandidate } from "./metadata";

export interface ThumbnailRecord {
  originalUrl: string | null;
  resolvedUrl: string | null;
  width: number | null;
  height: number | null;
  mimeType: string | null;
  altText: string;
  attribution: string | null;
  sourceUrl: string;
  extractionMethod: ImageCandidate["method"] | "fallback";
  status: "ok" | "fallback";
  fallbackCategory: string | null;
}

const PRIORITY: Record<ImageCandidate["method"], number> = {
  "og:image": 0, "twitter:image": 1, "schema.org": 2, "rss-media": 3, "rss-enclosure": 4, api: 5, "article-img": 6, organisation: 7,
};

/**
 * Picks the best thumbnail: (1) article metadata, (2) in-article images, (3) official organisation
 * imagery, (4) a designed, category-specific fallback. Candidates must be safe URLs; when a verifier
 * is given, each is checked with HEAD for a safe raster image content type (no SVG).
 */
export async function selectThumbnail(args: {
  candidates: ImageCandidate[];
  articleUrl: string;
  sourceName: string;
  headline: string;
  category: string;
  verify?: FetchFn;
  maxVerify?: number;
}): Promise<ThumbnailRecord> {
  const sorted = [...args.candidates]
    .filter((c) => checkUrlSyntax(c.url).ok && c.url.startsWith("https://"))
    .filter((c) => c.method !== "article-img" || !isJunkImage(c.url, c.width, c.height))
    .filter((c) => !(c.width && c.width < 200))
    .sort((a, b) => PRIORITY[a.method] - PRIORITY[b.method]);

  let checked = 0;
  for (const c of sorted) {
    let mime: string | null = guessMime(c.url);
    if (args.verify && checked < (args.maxVerify ?? 3)) {
      checked++;
      const head = await args.verify(c.url, { method: "HEAD", timeoutMs: 6000, retries: 0, accept: "image/*" });
      if (!head.ok || !isSafeImageType(head.contentType)) continue;
      mime = head.contentType!.split(";")[0];
      c.url = head.url;
    } else if (mime === "image/svg+xml") {
      continue;
    }
    return {
      originalUrl: c.url,
      resolvedUrl: c.url,
      width: c.width ?? null,
      height: c.height ?? null,
      mimeType: mime,
      altText: (c.alt?.trim() || `Image from ${args.sourceName}: ${args.headline}`).slice(0, 300),
      attribution: args.sourceName,
      sourceUrl: args.articleUrl,
      extractionMethod: c.method,
      status: "ok",
      fallbackCategory: null,
    };
  }
  return {
    originalUrl: null, resolvedUrl: null, width: null, height: null, mimeType: null,
    altText: "", attribution: null, sourceUrl: args.articleUrl,
    extractionMethod: "fallback", status: "fallback", fallbackCategory: args.category,
  };
}

function guessMime(url: string): string | null {
  const m = url.toLowerCase().match(/\.(jpe?g|png|webp|gif|avif|svg)(\?|$)/);
  if (!m) return null;
  return { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif", svg: "image/svg+xml" }[m[1]] ?? null;
}
