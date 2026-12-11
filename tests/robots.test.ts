import { describe, expect, it, beforeEach } from "vitest";
import { clearRobotsCache, isAllowed, parseRobots, robotsAllows } from "@/lib/ingest/robots";

const TXT = `
# example
User-agent: *
Disallow: /private/
Allow: /private/public-page
Disallow: /*.pdf$

User-agent: OtherBot
Disallow: /
`;

describe("robots.txt", () => {
  beforeEach(() => clearRobotsCache());

  it("applies longest-match Allow/Disallow for the * group", () => {
    const rules = parseRobots(TXT);
    expect(isAllowed(rules, "/news/today")).toBe(true);
    expect(isAllowed(rules, "/private/x")).toBe(false);
    expect(isAllowed(rules, "/private/public-page")).toBe(true);
    expect(isAllowed(rules, "/files/report.pdf")).toBe(false);
    expect(isAllowed(rules, "/files/report.pdf?x=1")).toBe(true);
  });

  it("prefers a group naming our product token", () => {
    const rules = parseRobots("User-agent: *\nDisallow:\n\nUser-agent: MarketRadarBot\nDisallow: /feeds\n");
    expect(isAllowed(rules, "/feeds/rss")).toBe(false);
    expect(isAllowed(rules, "/other")).toBe(true);
  });

  it("treats a missing robots.txt as allowed and a server error as disallowed", async () => {
    expect(await robotsAllows(new URL("https://a.example/x"), async () => ({ status: 404, body: "" }))).toBe(true);
    expect(await robotsAllows(new URL("https://b.example/x"), async () => ({ status: 503, body: "" }))).toBe(false);
    expect(await robotsAllows(new URL("https://c.example/x"), async () => null)).toBe(false);
  });

  it("caches per origin", async () => {
    let calls = 0;
    const f = async () => (calls++, { status: 200, body: "User-agent: *\nDisallow: /no\n" });
    expect(await robotsAllows(new URL("https://d.example/yes"), f)).toBe(true);
    expect(await robotsAllows(new URL("https://d.example/no/1"), f)).toBe(false);
    expect(calls).toBe(1);
  });
});
