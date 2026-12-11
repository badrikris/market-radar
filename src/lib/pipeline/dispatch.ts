/**
 * Where "Run now" executes the pipeline.
 *
 * - "inline" (default): inside the web server, after the response is sent (Next.js `after()`).
 *   Fine for Docker, a VM or `npm start`. On serverless hosts the run is cut off at the function's
 *   duration limit (Vercel Hobby: 300 seconds), which is usually too short for a full run.
 * - "github": dispatches the `pipeline.yml` GitHub Actions workflow, which runs `npm run pipeline:run`
 *   against the same DATABASE_URL. Use this on Vercel's free plan. Needs GITHUB_DISPATCH_TOKEN
 *   (fine-grained token with "Actions: read and write" on the repository) and GITHUB_REPOSITORY
 *   ("owner/name"). GITHUB_WORKFLOW_REF (default "main") is the branch the workflow runs on.
 */
export type PipelineRunner = "inline" | "github";

export function pipelineRunner(env: NodeJS.ProcessEnv = process.env): PipelineRunner {
  return env.PIPELINE_RUNNER?.trim().toLowerCase() === "github" ? "github" : "inline";
}

export interface GithubDispatchConfig {
  token: string;
  repository: string;
  ref: string;
  workflow: string;
}

/** Reads the GitHub dispatch settings, or returns the name of the first missing variable. */
export function githubDispatchConfig(env: NodeJS.ProcessEnv = process.env): GithubDispatchConfig | { missing: string } {
  const token = env.GITHUB_DISPATCH_TOKEN?.trim();
  if (!token) return { missing: "GITHUB_DISPATCH_TOKEN" };
  const repository = env.GITHUB_REPOSITORY?.trim();
  if (!repository || !/^[\w.-]+\/[\w.-]+$/.test(repository)) return { missing: "GITHUB_REPOSITORY" };
  return { token, repository, ref: env.GITHUB_WORKFLOW_REF?.trim() || "main", workflow: env.GITHUB_WORKFLOW_FILE?.trim() || "pipeline.yml" };
}

/** Starts the pipeline workflow on GitHub Actions. Throws with a readable message on failure. */
export async function dispatchGithubRun(cfg: GithubDispatchConfig, inputs: Record<string, string>, fetchImpl: typeof fetch = fetch): Promise<void> {
  const url = `https://api.github.com/repos/${cfg.repository}/actions/workflows/${encodeURIComponent(cfg.workflow)}/dispatches`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${cfg.token}`,
      "content-type": "application/json",
      "user-agent": "market-radar",
      "x-github-api-version": "2022-11-28",
    },
    body: JSON.stringify({ ref: cfg.ref, inputs }),
  });
  if (res.status !== 204 && res.status !== 200) {
    const detail = await res.text().catch(() => "");
    throw new Error(`GitHub workflow dispatch failed (${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
}
