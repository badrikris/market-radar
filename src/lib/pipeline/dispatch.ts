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

/** A failed workflow dispatch. `githubMessage` is GitHub's own error text (never contains the token). */
export class DispatchError extends Error {
  constructor(
    readonly status: number,
    readonly githubMessage: string,
  ) {
    super(`GitHub workflow dispatch failed (${status})${githubMessage ? `: ${githubMessage}` : ""}`);
  }
}

/** Plain-language cause and fix for a failed dispatch, shown to administrators. */
export function explainDispatchError(e: unknown, cfg: Pick<GithubDispatchConfig, "repository" | "ref" | "workflow">): string {
  if (!(e instanceof DispatchError)) return `Could not reach GitHub to start the run (${e instanceof Error ? e.message : "network error"}). Try again in a minute.`;
  const gh = e.githubMessage ? ` GitHub said: "${e.githubMessage}".` : "";
  const prefix = `Could not start the run on GitHub Actions (HTTP ${e.status}).${gh}`;
  switch (e.status) {
    case 401:
      return `${prefix} GITHUB_DISPATCH_TOKEN is not valid: it was copied incompletely, revoked or has expired. Create a new token, update the variable in your host and redeploy.`;
    case 403:
      return `${prefix} The token cannot start workflows in ${cfg.repository}. Edit the token on GitHub: Repository access must include ${cfg.repository}, and Permissions → Actions must be "Read and write". If the repository belongs to an organisation, an owner may need to approve the token.`;
    case 404:
      return `${prefix} GitHub cannot find ${cfg.repository} or its ${cfg.workflow} workflow with this token. Check that GITHUB_REPOSITORY is exactly owner/name, that the token's Repository access includes it, and that the workflow is on the default branch.`;
    case 422:
      return `${prefix} The branch "${cfg.ref}" does not exist or does not contain ${cfg.workflow}. Set GITHUB_WORKFLOW_REF to the branch that has the workflow (usually main).`;
    default:
      return `${prefix} Try again in a minute. If it keeps failing, check githubstatus.com.`;
  }
}

/** Starts the pipeline workflow on GitHub Actions. Throws DispatchError when GitHub refuses. */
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
    const text = await res.text().catch(() => "");
    let message = "";
    try {
      message = String((JSON.parse(text) as { message?: unknown }).message ?? "");
    } catch {
      message = text;
    }
    throw new DispatchError(res.status, message.replace(/\s+/g, " ").trim().slice(0, 200));
  }
}
