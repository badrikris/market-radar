import { describe, expect, it } from "vitest";
import { dbOptionsFromEnv, DEFAULT_PGLITE_DIR } from "@/lib/db/factory";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe("database options from the environment", () => {
  it("treats empty PGLITE_DIR and DATABASE_URL (as in a copied .env.example) as unset", () => {
    expect(dbOptionsFromEnv(env({ PGLITE_DIR: "", DATABASE_URL: "" }))).toEqual({ url: undefined, pgliteDir: DEFAULT_PGLITE_DIR });
    expect(dbOptionsFromEnv(env({ PGLITE_DIR: "   " }))).toEqual({ url: undefined, pgliteDir: ".data/pglite" });
  });
  it("uses values when set", () => {
    expect(dbOptionsFromEnv(env({ PGLITE_DIR: "/tmp/x", DATABASE_URL: "postgres://u@h/db" }))).toEqual({ url: "postgres://u@h/db", pgliteDir: "/tmp/x" });
  });
});
