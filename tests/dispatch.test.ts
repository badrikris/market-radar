import { describe, expect, it } from "vitest";
import { dispatchGithubRun, githubDispatchConfig, pipelineRunner } from "@/lib/pipeline/dispatch";

describe("pipeline dispatch", () => {
  it("defaults to the inline runner", () => {
    expect(pipelineRunner({} as NodeJS.ProcessEnv)).toBe("inline");
    expect(pipelineRunner({ PIPELINE_RUNNER: "GitHub " } as unknown as NodeJS.ProcessEnv)).toBe("github");
  });

  it("names the first missing setting", () => {
    expect(githubDispatchConfig({} as NodeJS.ProcessEnv)).toEqual({ missing: "GITHUB_DISPATCH_TOKEN" });
    expect(githubDispatchConfig({ GITHUB_DISPATCH_TOKEN: "t", GITHUB_REPOSITORY: "bad repo" } as unknown as NodeJS.ProcessEnv)).toEqual({ missing: "GITHUB_REPOSITORY" });
    expect(githubDispatchConfig({ GITHUB_DISPATCH_TOKEN: "t", GITHUB_REPOSITORY: "acme/radar" } as unknown as NodeJS.ProcessEnv)).toEqual({ token: "t", repository: "acme/radar", ref: "main", workflow: "pipeline.yml" });
  });

  it("posts a workflow dispatch and reports failures", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const ok = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const cfg = { token: "t", repository: "acme/radar", ref: "main", workflow: "pipeline.yml" };
    await dispatchGithubRun(cfg, { kind: "manual", slot: "manual:x" }, ok);
    expect(calls[0].url).toBe("https://api.github.com/repos/acme/radar/actions/workflows/pipeline.yml/dispatches");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ ref: "main", inputs: { kind: "manual", slot: "manual:x" } });
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe("Bearer t");

    const denied = (async () => new Response("Bad credentials", { status: 401 })) as unknown as typeof fetch;
    await expect(dispatchGithubRun(cfg, {}, denied)).rejects.toThrow(/401/);
  });
});
