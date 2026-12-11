/**
 * Minimal robots.txt support (RFC 9309): groups by user-agent, Allow/Disallow with longest-match
 * precedence, `*` and `$` wildcards. Rules for our product token win over `*`.
 * Failure policy follows the RFC: 4xx (no robots.txt) means allowed; 5xx or network failure means
 * the site is treated as disallowed for this run.
 */

export const ROBOTS_TOKEN = "marketradarbot";

interface Rule {
  allow: boolean;
  path: string;
}

export function parseRobots(text: string, token = ROBOTS_TOKEN): Rule[] {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      lastWasAgent = false;
      if (key === "disallow" && value === "") continue; // empty Disallow allows everything
      current.rules.push({ allow: key === "allow", path: value });
    } else {
      lastWasAgent = false;
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && token.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  return chosen.flatMap((g) => g.rules);
}

function ruleMatches(rulePath: string, path: string): boolean {
  const anchored = rulePath.endsWith("$");
  const body = anchored ? rulePath.slice(0, -1) : rulePath;
  const re = new RegExp("^" + body.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + (anchored ? "$" : ""));
  return re.test(path);
}

export function isAllowed(rules: Rule[], pathAndQuery: string): boolean {
  let best: Rule | null = null;
  for (const r of rules) {
    if (!ruleMatches(r.path, pathAndQuery)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow && !best.allow)) best = r;
  }
  return best ? best.allow : true;
}

type RobotsFetch = (url: string) => Promise<{ status: number; body: string } | null>;

const cache = new Map<string, { rules: Rule[] | "deny"; at: number }>();
const TTL_MS = 6 * 60 * 60 * 1000;

/** Returns true when robots.txt for the URL's origin permits fetching it. */
export async function robotsAllows(url: URL, fetchRobots: RobotsFetch): Promise<boolean> {
  const origin = url.origin;
  let entry = cache.get(origin);
  if (!entry || Date.now() - entry.at > TTL_MS) {
    const res = await fetchRobots(`${origin}/robots.txt`).catch(() => null);
    let rules: Rule[] | "deny";
    if (!res || res.status >= 500 || res.status === 429) rules = "deny";
    else if (res.status >= 400) rules = [];
    else rules = parseRobots(res.body);
    entry = { rules, at: Date.now() };
    cache.set(origin, entry);
  }
  if (entry.rules === "deny") return false;
  return isAllowed(entry.rules, url.pathname + url.search);
}

export function clearRobotsCache() {
  cache.clear();
}
