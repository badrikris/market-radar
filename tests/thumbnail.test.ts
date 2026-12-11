import { describe, expect, it } from "vitest";
import { fakeFetch, rss } from "./helpers";
import { extractMetadata } from "@/lib/ingest/metadata";
import { parseFeed } from "@/lib/ingest/rss";
import { selectThumbnail } from "@/lib/ingest/thumbnail";
import { magicMatches, proxyImage } from "@/lib/feed/image-proxy";
import type { ImageCandidate } from "@/lib/ingest/metadata";

const PAGE = "https://news.example.org/story";
const base = { articleUrl: PAGE, sourceName: "Example News", headline: "Publisher launches AI tool", category: "product" };

describe("thumbnail extraction", () => {
  it("extracts og:image, twitter:image and schema.org JSON-LD images in priority order", () => {
    const html = `<html><head>
      <meta property="og:image" content="/img/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:alt" content="Editors at work">
      <meta name="twitter:image" content="https://cdn.example.org/tw.png">
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"NewsArticle","image":{"@type":"ImageObject","url":"https://cdn.example.org/ld.webp","width":1600}}</script>
      </head><body><article><p>Body</p></article></body></html>`;
    const m = extractMetadata(html, PAGE);
    expect(m.images.map((i) => [i.method, i.url])).toEqual([
      ["og:image", "https://news.example.org/img/og.jpg"],
      ["twitter:image", "https://cdn.example.org/tw.png"],
      ["schema.org", "https://cdn.example.org/ld.webp"],
    ]);
    expect(m.images[0]).toMatchObject({ width: 1200, alt: "Editors at work" });
  });

  it("handles JSON-LD @graph and image arrays", () => {
    const html = `<script type="application/ld+json">{"@graph":[{"@type":"WebSite"},{"@type":"Article","image":["https://cdn.example.org/a.jpg"]}]}</script>`;
    expect(extractMetadata(html, PAGE).images).toEqual([{ url: "https://cdn.example.org/a.jpg", method: "schema.org", width: undefined, height: undefined }]);
  });

  it("extracts RSS media:content, media:thumbnail and image enclosures, ignoring non-image enclosures", () => {
    const xml = rss([{ title: "A", link: "https://news.example.org/a", image: "https://cdn.example.org/media.jpg" }]).replace(
      "</item>",
      `<media:thumbnail url="https://cdn.example.org/thumb.jpg"/><enclosure url="https://cdn.example.org/enc.png" type="image/png" length="1"/><enclosure url="https://cdn.example.org/pod.mp3" type="audio/mpeg" length="1"/></item>`,
    );
    const [item] = parseFeed(xml).items;
    expect(item.images.map((i) => [i.method, i.url])).toEqual([
      ["rss-media", "https://cdn.example.org/media.jpg"],
      ["rss-media", "https://cdn.example.org/thumb.jpg"],
      ["rss-enclosure", "https://cdn.example.org/enc.png"],
    ]);
    expect(item.images[0]).toMatchObject({ width: 1200, height: 630 });
  });
});

describe("thumbnail selection", () => {
  const cands: ImageCandidate[] = [
    { url: "https://cdn.example.org/rss.jpg", method: "rss-media" },
    { url: "https://cdn.example.org/og.jpg", method: "og:image", alt: "A meeting room" },
  ];

  it("selects the highest-priority valid image and preserves attribution", async () => {
    const verify = fakeFetch({ "https://cdn.example.org/og.jpg": { contentType: "image/jpeg" } });
    const t = await selectThumbnail({ ...base, candidates: cands.map((c) => ({ ...c })), verify });
    expect(t).toMatchObject({ status: "ok", extractionMethod: "og:image", resolvedUrl: "https://cdn.example.org/og.jpg", mimeType: "image/jpeg", altText: "A meeting room", attribution: "Example News", sourceUrl: PAGE });
    expect(verify.calls).toEqual(["HEAD https://cdn.example.org/og.jpg"]);
  });

  it("generates meaningful alt text when the source provides none", async () => {
    const t = await selectThumbnail({ ...base, candidates: [{ url: "https://cdn.example.org/x.jpg", method: "rss-media" }] });
    expect(t.altText).toBe("Image from Example News: Publisher launches AI tool");
  });

  it("falls back to the designed category placeholder when no image exists", async () => {
    const t = await selectThumbnail({ ...base, candidates: [] });
    expect(t).toMatchObject({ status: "fallback", extractionMethod: "fallback", resolvedUrl: null, fallbackCategory: "product", sourceUrl: PAGE });
  });

  it("skips broken images (404 or non-image content) and falls back", async () => {
    const verify = fakeFetch({ "https://cdn.example.org/rss.jpg": { contentType: "text/html" } }); // og.jpg → 404
    const t = await selectThumbnail({ ...base, candidates: cands.map((c) => ({ ...c })), verify });
    expect(t.status).toBe("fallback");
    expect(verify.calls).toHaveLength(2);
  });

  it("uses the next valid candidate when the first is broken", async () => {
    const verify = fakeFetch({ "https://cdn.example.org/rss.jpg": { contentType: "image/webp" } });
    const t = await selectThumbnail({ ...base, candidates: cands.map((c) => ({ ...c })), verify });
    expect(t).toMatchObject({ status: "ok", extractionMethod: "rss-media", mimeType: "image/webp" });
  });

  it("rejects unsafe URLs and SVG", async () => {
    for (const url of ["http://127.0.0.1/a.jpg", "http://169.254.169.254/latest/meta-data", "file:///etc/passwd", "javascript:alert(1)", "https://cdn.example.org/logo-chart.svg", "https://localhost/a.jpg", "http://cdn.example.org/plain-http.jpg"]) {
      const t = await selectThumbnail({ ...base, candidates: [{ url, method: "og:image" }] });
      expect(t.status, url).toBe("fallback");
    }
    const verify = fakeFetch({ "https://cdn.example.org/pic": { contentType: "image/svg+xml" } });
    expect((await selectThumbnail({ ...base, candidates: [{ url: "https://cdn.example.org/pic", method: "og:image" }], verify })).status).toBe("fallback");
  });
});

describe("image proxy", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
  const publicLookup = async () => ["93.184.216.34"];
  const respond = (status: number, body: BodyInit | null, headers: Record<string, string> = {}) => async () => new Response(body, { status, headers });

  it("serves safe raster images", async () => {
    const r = await proxyImage("https://cdn.example.org/a.jpg", { lookup: publicLookup, fetchImpl: respond(200, JPEG, { "content-type": "image/jpeg" }) as typeof fetch });
    expect(r).toMatchObject({ ok: true, contentType: "image/jpeg" });
  });

  it("rejects private, metadata, non-http and DNS-rebinding targets without fetching", async () => {
    let called = 0;
    const fetchImpl = (async () => { called++; return new Response(JPEG, { headers: { "content-type": "image/jpeg" } }); }) as typeof fetch;
    for (const u of ["http://127.0.0.1/a.jpg", "http://169.254.169.254/latest/meta-data", "file:///etc/passwd", "javascript:alert(1)", "http://localhost/a.jpg"]) {
      expect((await proxyImage(u, { lookup: publicLookup, fetchImpl })).ok, u).toBe(false);
    }
    expect((await proxyImage("https://rebind.example.org/a.jpg", { lookup: async () => ["10.0.0.5"], fetchImpl })).ok).toBe(false);
    expect(called).toBe(0);
  });

  it("does not follow redirects to private addresses", async () => {
    const fetchImpl = respond(302, null, { location: "http://169.254.169.254/latest" }) as typeof fetch;
    expect(await proxyImage("https://cdn.example.org/a.jpg", { lookup: publicLookup, fetchImpl })).toMatchObject({ ok: false });
  });

  it("rejects SVG, HTML disguised as an image, oversized bodies and hotlink refusals", async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    expect((await proxyImage("https://cdn.example.org/a", { lookup: publicLookup, fetchImpl: respond(200, svg, { "content-type": "image/svg+xml" }) as typeof fetch })).ok).toBe(false);
    expect((await proxyImage("https://cdn.example.org/a", { lookup: publicLookup, fetchImpl: respond(200, "<html>", { "content-type": "image/png" }) as typeof fetch })).ok).toBe(false);
    expect((await proxyImage("https://cdn.example.org/a", { lookup: publicLookup, maxBytes: 4, fetchImpl: respond(200, JPEG, { "content-type": "image/jpeg" }) as typeof fetch })).ok).toBe(false);
    expect(await proxyImage("https://cdn.example.org/a", { lookup: publicLookup, fetchImpl: respond(403, null) as typeof fetch })).toEqual({ ok: false, reason: "hotlinking refused" });
  });

  it("sends no Referer header", async () => {
    let headers: HeadersInit | undefined;
    const fetchImpl = (async (_u: string, init?: RequestInit) => { headers = init?.headers; return new Response(JPEG, { headers: { "content-type": "image/jpeg" } }); }) as typeof fetch;
    await proxyImage("https://cdn.example.org/a.jpg", { lookup: publicLookup, fetchImpl });
    expect(Object.keys(headers as Record<string, string>).map((h) => h.toLowerCase())).not.toContain("referer");
  });

  it("sniffs magic bytes", () => {
    expect(magicMatches(JPEG, "image/jpeg")).toBe(true);
    expect(magicMatches(JPEG, "image/png")).toBe(false);
  });
});
