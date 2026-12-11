import { XMLParser } from "fast-xml-parser";
import { stripHtml } from "./text";

export interface FeedItem {
  title: string;
  link: string;
  description: string;
  contentText: string;
  publishedAt: Date | null;
  author: string | null;
  images: { url: string; width?: number; height?: number; method: "rss-media" | "rss-enclosure"; alt?: string }[];
  categories: string[];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  processEntities: true,
  htmlEntities: true,
  // Protect against entity-expansion attacks.
  allowBooleanAttributes: true,
});

const asArray = <T,>(x: T | T[] | undefined | null): T[] => (x == null ? [] : Array.isArray(x) ? x : [x]);

function text(x: unknown): string {
  if (x == null) return "";
  if (typeof x === "string" || typeof x === "number") return String(x);
  if (typeof x === "object" && "#text" in (x as Record<string, unknown>)) return String((x as Record<string, unknown>)["#text"] ?? "");
  return "";
}

function parseDate(s: string): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

/** Parses RSS 2.0, RSS 1.0/RDF and Atom feeds into a common shape. */
export function parseFeed(xml: string): { title: string; items: FeedItem[] } {
  if (/<!ENTITY/i.test(xml)) throw new Error("Feed contains DTD entities; rejected");
  const doc = parser.parse(xml);
  if (doc.rss?.channel) {
    const ch = doc.rss.channel;
    return { title: text(ch.title), items: asArray(ch.item).map(rssItem) };
  }
  if (doc["rdf:RDF"]) {
    const r = doc["rdf:RDF"];
    return { title: text(r.channel?.title), items: asArray(r.item).map(rssItem) };
  }
  if (doc.feed) {
    const f = doc.feed;
    return { title: text(f.title), items: asArray(f.entry).map(atomEntry) };
  }
  throw new Error("Unrecognised feed format");
}

function mediaImages(item: Record<string, unknown>): FeedItem["images"] {
  const images: FeedItem["images"] = [];
  const push = (m: Record<string, unknown>, method: "rss-media" | "rss-enclosure") => {
    const url = (m["@_url"] ?? m["@_href"]) as string | undefined;
    if (!url) return;
    const type = (m["@_type"] as string | undefined) ?? "";
    const medium = (m["@_medium"] as string | undefined) ?? "";
    if (type && !type.startsWith("image/")) return;
    if (!type && medium && medium !== "image") return;
    images.push({ url, width: Number(m["@_width"]) || undefined, height: Number(m["@_height"]) || undefined, method });
  };
  for (const m of asArray(item["media:content"] as Record<string, unknown>[])) push(m, "rss-media");
  for (const g of asArray(item["media:group"] as Record<string, unknown>[])) for (const m of asArray(g["media:content"] as Record<string, unknown>[])) push(m, "rss-media");
  for (const m of asArray(item["media:thumbnail"] as Record<string, unknown>[])) push({ ...m, "@_medium": "image" }, "rss-media");
  for (const e of asArray(item.enclosure as Record<string, unknown>[])) push(e, "rss-enclosure");
  return images;
}

function rssItem(it: Record<string, unknown>): FeedItem {
  const html = text(it["content:encoded"]) || text(it.description);
  return {
    title: stripHtml(text(it.title)),
    link: text(it.link) || text((it.guid as Record<string, unknown>)?.["#text"] ?? it.guid),
    description: stripHtml(text(it.description)).slice(0, 1200),
    contentText: stripHtml(html).slice(0, 20000),
    publishedAt: parseDate(text(it.pubDate) || text(it["dc:date"])),
    author: text(it["dc:creator"]) || text(it.author) || null,
    images: mediaImages(it),
    categories: asArray(it.category as unknown[]).map(text).filter(Boolean),
  };
}

function atomEntry(e: Record<string, unknown>): FeedItem {
  const links = asArray(e.link as Record<string, unknown>[]);
  const alt = links.find((l) => !l["@_rel"] || l["@_rel"] === "alternate") ?? links[0];
  const html = text(e.content) || text(e.summary);
  const images = mediaImages(e);
  for (const l of links) if (l["@_rel"] === "enclosure" && String(l["@_type"] ?? "").startsWith("image/")) images.push({ url: String(l["@_href"]), method: "rss-enclosure" });
  return {
    title: stripHtml(text(e.title)),
    link: String(alt?.["@_href"] ?? ""),
    description: stripHtml(text(e.summary) || html).slice(0, 1200),
    contentText: stripHtml(html).slice(0, 20000),
    publishedAt: parseDate(text(e.published) || text(e.updated)),
    author: text((e.author as Record<string, unknown>)?.name) || null,
    images,
    categories: asArray(e.category as Record<string, unknown>[]).map((c) => String(c?.["@_term"] ?? "")).filter(Boolean),
  };
}
