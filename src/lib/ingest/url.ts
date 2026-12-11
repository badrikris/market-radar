/** URL canonicalisation used for article-level deduplication. */

const TRACKING_PARAMS = [
  /^utm_/i, /^mc_(cid|eid)$/i, /^fbclid$/i, /^gclid$/i, /^dclid$/i, /^msclkid$/i, /^yclid$/i, /^igshid$/i,
  /^_hs(enc|mi)$/i, /^mkt_tok$/i, /^ref(_src|_url)?$/i, /^source$/i, /^cmpid$/i, /^campaign$/i, /^s_kwcid$/i,
  /^trk$/i, /^share$/i, /^spm$/i, /^ito$/i, /^ncid$/i, /^cid$/i, /^sr_share$/i, /^__s$/i, /^oly_(anon|enc)_id$/i, /^vero_/i, /^wt\.mc_id$/i,
];

export function canonicaliseUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return raw.trim();
  }
  u.hash = "";
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  if ((u.protocol === "http:" && u.port === "80") || (u.protocol === "https:" && u.port === "443")) u.port = "";
  u.protocol = "https:";
  const kept = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAMS.some((p) => p.test(k)));
  kept.sort(([a], [b]) => a.localeCompare(b));
  u.search = kept.length ? "?" + kept.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&") : "";
  let path = u.pathname.replace(/\/{2,}/g, "/");
  path = path.replace(/\/(index\.(html?|php))$/i, "/");
  if (path.length > 1) path = path.replace(/\/$/, "");
  u.pathname = path;
  return u.toString();
}

export function hostOf(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function faviconFor(raw: string): string | null {
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.hostname}/favicon.ico`;
  } catch {
    return null;
  }
}
