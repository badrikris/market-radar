import { parse, type HTMLElement } from "node-html-parser";
import { decodeEntities, stripHtml } from "./text";

export interface ImageCandidate {
  url: string;
  width?: number;
  height?: number;
  alt?: string;
  method: "og:image" | "twitter:image" | "schema.org" | "rss-media" | "rss-enclosure" | "api" | "article-img" | "organisation";
}

export interface PageMetadata {
  title: string | null;
  description: string | null;
  canonicalUrl: string | null;
  siteName: string | null;
  publishedAt: Date | null;
  modifiedAt: Date | null;
  author: string | null;
  favicon: string | null;
  images: ImageCandidate[];
  bodyText: string;
  robotsNoIndex: boolean;
}

const abs = (u: string | undefined | null, base: string) => {
  if (!u) return null;
  try {
    return new URL(decodeEntities(u.trim()), base).toString();
  } catch {
    return null;
  }
};

const dateOrNull = (s?: string | null) => {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
};

/** Images that are almost never representative of the article. */
const JUNK_IMAGE = /(pixel|tracking|spacer|blank|1x1|avatar|gravatar|author|profile|logo|icon|sprite|badge|banner|ads?[/_-]|advert|doubleclick|share|social|emoji|placeholder|loading)/i;

export function isJunkImage(url: string, width?: number, height?: number): boolean {
  if (JUNK_IMAGE.test(url)) return true;
  if (/\.svg(\?|$)/i.test(url)) return true;
  if (url.startsWith("data:")) return true;
  if ((width && width < 200) || (height && height < 100)) return true;
  return false;
}

export function extractMetadata(html: string, pageUrl: string): PageMetadata {
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: false, noscript: false, pre: true } });
  const meta = (sel: string) => root.querySelector(sel)?.getAttribute("content")?.trim() || null;
  const images: ImageCandidate[] = [];

  const og = abs(meta('meta[property="og:image:secure_url"]') ?? meta('meta[property="og:image"]') ?? meta('meta[name="og:image"]'), pageUrl);
  if (og) images.push({ url: og, method: "og:image", width: Number(meta('meta[property="og:image:width"]')) || undefined, height: Number(meta('meta[property="og:image:height"]')) || undefined, alt: meta('meta[property="og:image:alt"]') ?? undefined });
  const tw = abs(meta('meta[name="twitter:image"]') ?? meta('meta[name="twitter:image:src"]') ?? meta('meta[property="twitter:image"]'), pageUrl);
  if (tw) images.push({ url: tw, method: "twitter:image", alt: meta('meta[name="twitter:image:alt"]') ?? undefined });

  // Schema.org JSON-LD
  let ldPublished: string | null = null, ldModified: string | null = null, ldAuthor: string | null = null;
  for (const s of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(s.text);
      for (const node of flattenLd(data)) {
        const type = ([] as string[]).concat(node["@type"] ?? []).join(" ");
        if (!/Article|NewsArticle|BlogPosting|Report|PressRelease|WebPage/i.test(type)) continue;
        const img = node.image;
        const imgUrl = typeof img === "string" ? img : Array.isArray(img) ? (typeof img[0] === "string" ? img[0] : img[0]?.url) : img?.url;
        const u = abs(imgUrl, pageUrl);
        if (u) images.push({ url: u, method: "schema.org", width: Number(img?.width) || undefined, height: Number(img?.height) || undefined });
        ldPublished ??= node.datePublished ?? null;
        ldModified ??= node.dateModified ?? null;
        const a = Array.isArray(node.author) ? node.author[0] : node.author;
        ldAuthor ??= typeof a === "string" ? a : a?.name ?? null;
      }
    } catch {
      /* malformed JSON-LD is common; ignore */
    }
  }

  // Representative in-article images (priority 2)
  const container: HTMLElement = root.querySelector("article") ?? root.querySelector("main") ?? root;
  for (const img of container.querySelectorAll("img").slice(0, 25)) {
    const src = img.getAttribute("src") ?? img.getAttribute("data-src") ?? firstSrcset(img.getAttribute("srcset"));
    const u = abs(src, pageUrl);
    if (!u) continue;
    const w = Number(img.getAttribute("width")) || undefined;
    const h = Number(img.getAttribute("height")) || undefined;
    if (isJunkImage(u, w, h)) continue;
    if (img.closest("header, nav, footer, aside")) continue;
    images.push({ url: u, method: "article-img", width: w, height: h, alt: img.getAttribute("alt") ?? undefined });
  }

  const iconHref = root.querySelector('link[rel="icon"]')?.getAttribute("href") ?? root.querySelector('link[rel="shortcut icon"]')?.getAttribute("href") ?? root.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href");
  const bodyNode = root.querySelector("article") ?? root.querySelector("main") ?? root.querySelector("body");
  bodyNode?.querySelectorAll("script, style, nav, footer, header, aside, form, noscript").forEach((n) => n.remove());
  const robots = meta('meta[name="robots"]') ?? "";

  return {
    title: meta('meta[property="og:title"]') ?? (root.querySelector("title")?.text.trim() || null),
    description: meta('meta[property="og:description"]') ?? meta('meta[name="description"]'),
    canonicalUrl: abs(root.querySelector('link[rel="canonical"]')?.getAttribute("href"), pageUrl),
    siteName: meta('meta[property="og:site_name"]'),
    publishedAt: dateOrNull(meta('meta[property="article:published_time"]') ?? ldPublished ?? meta('meta[name="date"]') ?? meta('meta[name="citation_publication_date"]')),
    modifiedAt: dateOrNull(meta('meta[property="article:modified_time"]') ?? ldModified),
    author: meta('meta[name="author"]') ?? ldAuthor,
    favicon: abs(iconHref ?? "/favicon.ico", pageUrl),
    images: dedupeImages(images),
    bodyText: bodyNode ? stripHtml(bodyNode.innerHTML).slice(0, 30000) : "",
    robotsNoIndex: /noindex|noarchive/i.test(robots),
  };
}

function firstSrcset(srcset: string | undefined | null) {
  return srcset?.split(",")[0]?.trim().split(/\s+/)[0];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function flattenLd(data: any): any[] {
  if (!data) return [];
  if (Array.isArray(data)) return data.flatMap(flattenLd);
  if (data["@graph"]) return flattenLd(data["@graph"]);
  return [data];
}

function dedupeImages(list: ImageCandidate[]): ImageCandidate[] {
  const seen = new Set<string>();
  return list.filter((i) => (seen.has(i.url) ? false : (seen.add(i.url), true)));
}
