import { describe, expect, it } from "vitest";

import { aliasTarget, readPathAliases } from "./aliases.js";

const read = (configs: Record<string, unknown>) => (file: string) =>
  Promise.resolve((configs[file] as Record<string, unknown> | undefined) ?? null);

describe("path aliases", () => {
  it("reads every tsconfig below its own folder, the nearest one first", async () => {
    const aliases = await readPathAliases(
      ["tsconfig.json", "packages/ui/tsconfig.json", "packages/ui/tsconfig.app.json", "src/a.ts"],
      read({
        "tsconfig.json": { compilerOptions: { paths: { "@/*": ["./web/*"] } } },
        "packages/ui/tsconfig.json": { references: [{ path: "./tsconfig.app.json" }] },
        "packages/ui/tsconfig.app.json": { compilerOptions: { paths: { "@/*": ["./src/*"] } } }
      })
    );
    expect(aliasTarget(aliases, "packages/ui/src/A.vue", "@/shared/b")).toBe(
      "packages/ui/src/shared/b"
    );
    expect(aliasTarget(aliases, "web/A.vue", "@/shared/b")).toBe("web/shared/b");
    expect(aliasTarget(aliases, "web/A.vue", "lodash")).toBeUndefined();
  });

  it("honors baseUrl and an exact pattern, and leaves a target outside the codebase out", async () => {
    const aliases = await readPathAliases(
      ["tsconfig.json"],
      read({
        "tsconfig.json": {
          compilerOptions: {
            baseUrl: "./app",
            paths: { "~kit": ["./kit/index.ts"], "ext/*": ["../../shared/*"], "a*b": ["c*d"] }
          }
        }
      })
    );
    expect(aliases.map((alias) => alias.pattern)).toEqual(["~kit"]);
    expect(aliasTarget(aliases, "x.ts", "~kit")).toBe("app/kit/index.ts");
    expect(aliasTarget(aliases, "x.ts", "~kit/deep")).toBeUndefined();
  });

  it("knows SvelteKit's $lib beside a svelte.config file, without reading it", async () => {
    const asked: string[] = [];
    const aliases = await readPathAliases(["apps/site/svelte.config.js"], (file) => {
      asked.push(file);
      return Promise.resolve(null);
    });
    expect(asked).toEqual([]);
    expect(aliasTarget(aliases, "apps/site/src/routes/a.svelte", "$lib")).toBe("apps/site/src/lib");
    expect(aliasTarget(aliases, "apps/site/src/routes/a.svelte", "$lib/b/c")).toBe(
      "apps/site/src/lib/b/c"
    );
    expect(aliasTarget(aliases, "other/a.svelte", "$lib/b")).toBeUndefined();
  });
});
