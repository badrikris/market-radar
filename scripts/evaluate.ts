/**
 * Runs the Evaluator (Agent 8) on demand and prints a readable report.
 *   npx tsx scripts/evaluate.ts [--no-ai] [--json]
 * Uses DATABASE_URL, or the embedded database in PGLITE_DIR (default .data/pglite).
 */
import { createDb } from "@/lib/db/factory";
import { evaluateNow, getEvalRun } from "@/lib/eval";
import type { EvalSummary } from "@/lib/eval";

try {
  (process as unknown as { loadEnvFile?: (p?: string) => void }).loadEnvFile?.(".env");
} catch {
  /* no .env file */
}

const args = new Set(process.argv.slice(2));
const pct = (v: number | null | undefined) => (v == null ? "n/a" : `${Math.round(v * 100)}%`);
const num = (v: number | null | undefined, d = 2) => (v == null ? "n/a" : v.toFixed(d));

function report(s: EvalSummary) {
  const lines: string[] = [];
  const v = s.validity;
  lines.push("VALIDITY (deterministic)");
  lines.push(`  Checked: ${v.checked.insights} insights, ${v.checked.opportunities} opportunities, ${v.checked.threats} threats`);
  lines.push(`  Pass rate (no critical): ${pct(v.passRate)}   Clean rate (no warnings): ${pct(v.cleanRate)}`);
  lines.push(`  Evaluator actions: ${v.actions.retracted} retracted, ${v.actions.downgraded} evidence levels downgraded`);
  lines.push("");
  lines.push("TNQ RELEVANCE & STRATEGIC VALIDITY (AI judge — AI interpretation)");
  if (s.judge.status === "skipped") lines.push(`  Skipped: ${s.judge.reason ?? "n/a"}`);
  else {
    lines.push(`  Sampled: ${s.judge.sampled} (${s.judge.status})`);
    for (const [k, val] of Object.entries(s.judge.averages)) lines.push(`  ${k.replace(/_/g, " ").padEnd(20)} ${num(val, 1)} / 5`);
  }
  lines.push(`  Classifier calibration: ${s.relevance.status === "skipped" ? `skipped (${s.relevance.reason ?? ""})` : `${s.relevance.sampled} signals, MAE ${num(s.relevance.meanAbsError)}, ${s.relevance.misScored} possibly mis-scored`}`);
  lines.push("");
  lines.push(`FEED RELEVANCE (For You, aggregate over ${s.feed.users} users)`);
  if (s.feed.status !== "ok") lines.push(`  Skipped: ${s.feed.reason ?? "n/a"}`);
  else {
    const m = s.feed.metrics, t = s.feed.targets;
    lines.push(`  Strategic share top 20:   ${pct(m.strategicShareTop20)}  (target ≥ ${pct(t.minStrategicShareTop20)})`);
    lines.push(`  Avg pairwise similarity:  ${num(m.avgPairwiseSimilarity)}  (target ≤ ${t.maxAvgSimilarity})`);
    lines.push(`  Adjacent redundancy:      ${pct(m.redundancy)}  (target ≤ ${pct(t.maxRedundancy)})`);
    lines.push(`  Mix deviation:            ${num(m.mixDeviation)}  (target ≤ ${t.maxMixDeviation})`);
    lines.push(`  Explanation coverage:     ${pct(m.explanationCoverage)}  (target ≥ ${pct(t.minExplanationCoverage)})`);
    lines.push(`  Follow coverage:          ${pct(m.followCoverage)}`);
    lines.push(`  Fresh (≤7 days):          ${pct(m.freshShare7d)}   median age ${num(m.medianAgeDays, 1)} days`);
    lines.push(`  Negative-feedback match:  ${s.feed.suppressed.includes("negativeMatchShare") ? "hidden (fewer than 3 users)" : pct(m.negativeMatchShare)}`);
    lines.push(`  Saved-item match:         ${s.feed.suppressed.includes("positiveMatchShare") ? "hidden (fewer than 3 users)" : pct(m.positiveMatchShare)}`);
    if (m.mix && m.targetMix) lines.push(`  Mix actual/target: ${Object.keys(m.mix).map((k) => `${k} ${pct(m.mix![k as keyof typeof m.mix])}/${pct(m.targetMix![k as keyof typeof m.mix])}`).join(", ")}`);
  }
  const h = s.hygiene;
  lines.push("");
  lines.push(`FEED HYGIENE: ${h.missingSourceUrl} missing source URL, ${h.insecureThumbnails} non-HTTPS thumbnails, ${h.injectionHighRank} injection-flagged ranking high, ${h.possibleDuplicates} possible missed merges, ${h.implausibleDates} implausible dates`);
  lines.push("");
  lines.push(`FINDINGS: ${s.counts.critical} critical, ${s.counts.warning} warning, ${s.counts.info} info · AI calls: ${s.aiCalls}`);
  return lines.join("\n");
}

async function main() {
  const db = await createDb({ url: process.env.DATABASE_URL, pgliteDir: process.env.PGLITE_DIR ?? ".data/pglite" });
  try {
    const { evalRunId, summary } = await evaluateNow(db, args.has("--no-ai") ? { provider: null } : {});
    if (args.has("--json")) {
      console.log(JSON.stringify({ evalRunId, summary }, null, 2));
      return;
    }
    console.log(`Market Radar evaluation ${evalRunId}\n`);
    console.log(report(summary));
    const detail = await getEvalRun(db, evalRunId);
    const top = (detail?.findings ?? []).filter((f) => f.severity !== "info").slice(0, 25);
    if (top.length) {
      console.log("\nTOP FINDINGS");
      for (const f of top) console.log(`  [${f.severity.toUpperCase()}] ${f.subjectType}${f.subjectTitle ? ` "${f.subjectTitle.slice(0, 70)}"` : ""} · ${f.check}\n      ${f.message}`);
    }
  } finally {
    await db.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
