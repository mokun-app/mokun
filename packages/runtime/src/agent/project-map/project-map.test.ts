import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { normalizeProjectPath } from "./path-roles.js";
import {
  ensureProjectMap,
  formatProjectMapPrompt,
  refreshProjectMap,
  shouldEnableProjectMap
} from "./project-map-bootstrap.js";
import { applyStackProfile, applyStackProfileForPackage } from "./project-map-profiles.js";
import { packageRoleKey, resolveCanonicalPath } from "./project-map-scope.js";
import { runProjectMapConsistencyCheck } from "./project-map-consistency.js";
import { validateProjectMapWrite } from "./project-map-guards.js";
import { handleProjectMapTool } from "./project-map-tool.js";
import { packageForPath } from "./monorepo-discovery.js";
import { inferRoleForStack } from "./stack-profiles.js";
import {
  loadProjectMap,
  markPathsAfterWrites,
  saveProjectMap,
  syncProjectMapFromDisk,
  upsertEntry
} from "./project-map-store.js";
import { renderProjectMapMarkdown } from "./render-markdown.js";
import { createEmptyProjectMap, PROJECT_MAP_JSON_REL, PROJECT_MAP_MD_REL } from "./types.js";
import { makeTempDir } from "@mokun/core/test-support";

const tmpDirs: string[] = [];

const FRAGILE_GREENFIELD_MAP = { servingClass: "local_fragile" as const };

async function makeWorkspace(files: Record<string, string> = {}): Promise<string> {
  const dir = await makeTempDir("mokun-pmap-");
  tmpDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content, "utf8");
  }
  return dir;
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  for (const dir of tmpDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("stack profiles", () => {
  it("infers django and express roles", () => {
    expect(inferRoleForStack("manage.py", "django")).toBe("django.manage");
    expect(inferRoleForStack("src/index.ts", "express-api")).toBe("api.entry");
  });
});

describe("project-map path roles", () => {
  it("infers auth.login from app router login page", () => {
    expect(inferRoleForStack("src/app/(auth)/login/page.tsx", "nextjs-app-router")).toBe(
      "auth.login"
    );
    expect(inferRoleForStack("src/app/login/page.tsx", "nextjs-app-router")).toBe("auth.login");
  });

  it("separates login page from login API route roles", () => {
    expect(inferRoleForStack("src/app/api/auth/login/route.ts", "nextjs-app-router")).toBe(
      "auth.login.api"
    );
    expect(inferRoleForStack("src/app/(auth)/login/page.tsx", "nextjs-app-router")).toBe(
      "auth.login"
    );
  });

  it("normalizes paths", () => {
    expect(normalizeProjectPath("./src/foo.ts")).toBe("src/foo.ts");
  });
});

describe("shouldEnableProjectMap", () => {
  it("enables only when a map already exists or occupancy is not empty", () => {
    expect(shouldEnableProjectMap({ userMessage: "Build a new CMS from scratch" })).toBe(false);
    expect(
      shouldEnableProjectMap({
        userMessage: "Build a new CMS from scratch",
        occupancy: "empty"
      })
    ).toBe(false);
    expect(
      shouldEnableProjectMap({
        userMessage: "Build a new CMS from scratch",
        mapAlreadyExists: true
      })
    ).toBe(true);
    expect(
      shouldEnableProjectMap({
        userMessage: "Build a new CMS from scratch",
        occupancy: "sparse"
      })
    ).toBe(true);
    expect(
      shouldEnableProjectMap({
        userMessage: "Build a new CMS from scratch",
        occupancy: "existing"
      })
    ).toBe(true);
  });
});

describe("ensureProjectMap", () => {
  it("bootstraps nextjs map with existing files marked exists", async () => {
    const root = await makeWorkspace({
      "package.json": JSON.stringify({ dependencies: { next: "15.0.0" } }),
      "prisma/schema.prisma": "model User { id String @id }",
      "src/app/(auth)/login/page.tsx": "export default function Login() {}"
    });

    const { map, created } = await ensureProjectMap(root, {
      ...FRAGILE_GREENFIELD_MAP
    });

    expect(created).toBe(true);
    expect(map!.stack).toBe("nextjs-app-router");
    const login = map!.entries.find((e) => e.role === "auth.login");
    expect(login?.status).toBe("exists");

    const json = await readFile(path.join(root, PROJECT_MAP_JSON_REL), "utf8");
    expect(json).toContain("auth.login");
    const md = await readFile(path.join(root, PROJECT_MAP_MD_REL), "utf8");
    expect(md).toContain("auth.login");
  });

  it("does not create a project map on an empty workspace", async () => {
    const root = await makeWorkspace();
    const { map, created } = await ensureProjectMap(root, {
      ...FRAGILE_GREENFIELD_MAP
    });
    expect(created).toBe(false);
    expect(map).toBeNull();
  });

  it("does not seed package.json on empty occupancy", async () => {
    const root = await makeWorkspace();
    const { map, created } = await ensureProjectMap(root, {
      ...FRAGILE_GREENFIELD_MAP
    });
    expect(created).toBe(false);
    expect(map).toBeNull();
  });

  it("records index.html as exists when already on disk", async () => {
    const root = await makeWorkspace({
      "index.html": "<!doctype html><html></html>"
    });
    const { map, created } = await ensureProjectMap(root, {
      ...FRAGILE_GREENFIELD_MAP
    });
    expect(created).toBe(true);
    expect(map?.entries.some((e) => e.path === "index.html" && e.status === "exists")).toBe(true);
    expect(map?.entries.every((e) => e.status === "exists")).toBe(true);
  });

  it("discovers monorepo packages", async () => {
    const root = await makeWorkspace({
      "package.json": JSON.stringify({ private: true, workspaces: ["packages/*"] }),
      "packages/web/package.json": JSON.stringify({
        name: "@app/web",
        dependencies: { react: "19" }
      }),
      "packages/api/package.json": JSON.stringify({
        name: "@app/api",
        dependencies: { express: "5" }
      }),
      "packages/api/src/index.ts": "export {}"
    });

    const { map } = await ensureProjectMap(root, {});
    expect(map!.packages?.length).toBe(2);
    expect(packageForPath(map!.packages!, "packages/api/src/index.ts")?.root).toBe("packages/api");
  });

  it("refreshes an existing map with new disk files and drops deleted ones", async () => {
    const root = await makeWorkspace({
      "src/new-on-disk.ts": "export {}",
      "package.json": JSON.stringify({ dependencies: { next: "15.0.0" } })
    });
    const initial = createEmptyProjectMap("nextjs-app-router");
    initial.entries.push({ path: "src/legacy.ts", status: "exists" });
    await saveProjectMap(root, initial);

    const map = await refreshProjectMap(root, {
      existing: initial
    });
    expect(map.entries.some((e) => e.path === "src/legacy.ts")).toBe(false);
    expect(map.entries.some((e) => e.path === "src/new-on-disk.ts")).toBe(true);
  });

  it("records per-package canonical paths from existing monorepo files", async () => {
    const root = await makeWorkspace({
      "package.json": JSON.stringify({ private: true, workspaces: ["packages/*"] }),
      "packages/web/package.json": JSON.stringify({
        name: "@app/web",
        dependencies: { next: "15" }
      }),
      "packages/web/src/app/(auth)/login/page.tsx": "export default function Login() {}",
      "packages/api/package.json": JSON.stringify({
        name: "@app/api",
        dependencies: { express: "5" }
      })
    });
    const { map } = await ensureProjectMap(root, {
      ...FRAGILE_GREENFIELD_MAP
    });
    const scoped = packageRoleKey("packages/web", "auth.login");
    expect(map?.conventions.canonicalPaths?.[scoped]).toBe(
      "packages/web/src/app/(auth)/login/page.tsx"
    );
    expect(resolveCanonicalPath(map!, "auth.login", "packages/web")).toBe(
      "packages/web/src/app/(auth)/login/page.tsx"
    );
  });

  it("takes the stack from disk manifests, never from the user's wording", async () => {
    const root = await makeWorkspace({ "main.py": "print(1)" });
    const { map } = await ensureProjectMap(root, {});
    expect(["django", "nextjs-app-router", "react-spa"]).not.toContain(map?.stack);
  });

  it("keeps forbidden entries on refresh", async () => {
    const root = await makeWorkspace();
    const initial = createEmptyProjectMap("custom");
    initial.entries.push({ path: "src/custom.ts", status: "forbidden" });
    await saveProjectMap(root, initial);

    const { map, created } = await ensureProjectMap(root, {});
    expect(created).toBe(false);
    expect(map!.entries.some((e) => e.path === "src/custom.ts")).toBe(true);
  });
});

describe("applyStackProfileForPackage", () => {
  it("forbids no path of its own, whatever the stack", () => {
    let map = createEmptyProjectMap("monorepo-node");
    map.packages = [{ name: "@app/web", root: "packages/web", stack: "nextjs-app-router" }];
    map = applyStackProfileForPackage(map, "nextjs-app-router", "packages/web");
    expect(map.conventions.forbiddenPaths ?? []).toEqual([]);
    for (const id of ["nextjs-app-router", "express-api", "django"]) {
      expect(
        applyStackProfile(createEmptyProjectMap(id), id).conventions.forbiddenPaths ?? []
      ).toEqual([]);
    }
  });
});

describe("validateProjectMapWrite", () => {
  it("blocks duplicate login page when role already claimed", async () => {
    const root = await makeWorkspace({
      "src/app/(auth)/login/page.tsx": "existing"
    });
    let map = createEmptyProjectMap("nextjs-app-router");
    map.conventions.canonicalPaths = {
      "auth.login": "src/app/(auth)/login/page.tsx"
    };
    map = upsertEntry(map, {
      path: "src/app/(auth)/login/page.tsx",
      status: "exists",
      role: "auth.login"
    });
    await saveProjectMap(root, map);

    const result = await validateProjectMapWrite({
      map,
      workspaceRoot: root,
      tool: "workspace_create",
      relPath: "src/app/login/page.tsx"
    });
    expect(result.reason).toBe("canonical");
  });

  it("says nothing about a new path the map does not know", async () => {
    const root = await makeWorkspace();
    const result = await validateProjectMapWrite({
      map: createEmptyProjectMap("generic"),
      workspaceRoot: root,
      tool: "workspace_create",
      relPath: "src/unlisted.ts"
    });
    expect(result).toEqual({});
  });

  it("says nothing when workspace_create rewrites a file that exists", async () => {
    const root = await makeWorkspace({ "src/app.ts": "export const a = 1;\n" });
    const result = await validateProjectMapWrite({
      map: createEmptyProjectMap("generic"),
      workspaceRoot: root,
      tool: "workspace_create",
      relPath: "src/app.ts"
    });
    expect(result).toEqual({});
  });

  it.each(["js/world.js", "css/menu.css"])(
    "lets a static site add the module %s",
    async (added) => {
      const root = await makeWorkspace({ "js/audio.js": "", "css/styles.css": "" });
      let map = createEmptyProjectMap("vanilla-web");
      for (const known of ["js/main.js", "js/audio.js", "css/styles.css"]) {
        const role = inferRoleForStack(known, "vanilla-web");
        map = upsertEntry(map, { path: known, status: "exists", ...(role ? { role } : {}) });
      }
      const result = await validateProjectMapWrite({
        map,
        workspaceRoot: root,
        tool: "workspace_create",
        relPath: added
      });
      expect(result).toEqual({});
    }
  );

  it("lets a project hold many test files", async () => {
    const root = await makeWorkspace({ "tests/test_selection.py": "def test_a(): pass\n" });
    let map = createEmptyProjectMap("python-app");
    // Recorded the way the map records an existing file: with whatever role the stack infers.
    const role = inferRoleForStack("tests/test_selection.py", "python-app");
    map = upsertEntry(map, {
      path: "tests/test_selection.py",
      status: "exists",
      ...(role ? { role } : {})
    });
    const result = await validateProjectMapWrite({
      map,
      workspaceRoot: root,
      tool: "workspace_create",
      relPath: "tests/test_str_enums.py"
    });
    expect(result).toEqual({});
  });

  it("leaves Mokun's own folder out of the layout", async () => {
    const root = await makeWorkspace();
    const map = createEmptyProjectMap("generic");
    map.conventions.forbiddenPaths = [".mokun/**"];
    const result = await validateProjectMapWrite({
      map,
      workspaceRoot: root,
      tool: "workspace_create",
      relPath: ".mokun/tmp/1a2b3c4d/split.py"
    });
    expect(result).toEqual({});
  });

  it("steers instead of blocking forbidden layout opinions on capable", async () => {
    const root = await makeWorkspace();
    const map = createEmptyProjectMap("nextjs-app-router");
    map.conventions.forbiddenPaths = ["src/app/login/page.tsx"];

    const result = await validateProjectMapWrite({
      map,
      workspaceRoot: root,
      tool: "workspace_create",
      relPath: "src/app/login/page.tsx"
    });
    expect(result.reason).toBe("forbidden");
    expect(result.message).toContain(`workspace_verify_project\` with checks: ["contract"]`);
  });
});

describe("project_map tool", () => {
  it("forbids paths and runs consistency check", async () => {
    const root = await makeWorkspace({
      "src/app/(auth)/login/page.tsx": "a",
      "src/app/login/page.tsx": "b"
    });
    await saveProjectMap(root, createEmptyProjectMap("nextjs-app-router"));

    const forbidResult = JSON.parse(
      await handleProjectMapTool(root, { action: "forbid", paths: ["src/legacy/**"] })
    );
    expect(forbidResult.ok).toBe(true);
    const saved = (await loadProjectMap(root))!;
    expect(saved.entries.find((e) => e.path === "src/legacy/**")?.status).toBe("forbidden");

    const rejectResult = JSON.parse(
      await handleProjectMapTool(root, {
        action: "forbid",
        paths: ["/sw.js", "/Users/other/outside/project.ts"]
      })
    );
    expect(rejectResult.ok).toBe(false);
    expect(rejectResult.rejected?.length).toBe(2);

    const checkResult = JSON.parse(await handleProjectMapTool(root, { action: "check" }));
    expect(checkResult.issues.some((i: { code: string }) => i.code === "duplicate-app-route")).toBe(
      false
    );
  });

  it("no longer records intended files", async () => {
    const root = await makeWorkspace();
    await saveProjectMap(root, createEmptyProjectMap("generic"));
    const result = JSON.parse(
      await handleProjectMapTool(root, { action: "plan", paths: ["js/game.js"] })
    );
    expect(result.ok).toBe(false);
    expect((await loadProjectMap(root))!.entries).toEqual([]);
  });

  it("accepts stringified JSON paths from XML-style models", async () => {
    const root = await makeWorkspace();
    await saveProjectMap(root, createEmptyProjectMap("generic"));

    const result = JSON.parse(
      await handleProjectMapTool(root, {
        action: "forbid",
        paths: '["src/old/**", "scripts/legacy.sh"]'
      })
    );
    expect(result.ok).toBe(true);
    expect(result.updated).toEqual(["src/old/**", "scripts/legacy.sh"]);
  });
});

describe("runProjectMapConsistencyCheck", () => {
  it("raises no library-specific issue for duplicate middleware, schemas or app routes", async () => {
    const root = await makeWorkspace({
      "middleware.ts": "export {}",
      "src/middleware.ts": "export {}",
      "a/prisma/schema.prisma": "model U { passwordHash String }",
      "b/prisma/schema.prisma": "model U { passwordHash String }",
      "src/app/(auth)/login/page.tsx": "a",
      "src/app/login/page.tsx": "b",
      "src/user.ts": "export const u = (x: { password: string }) => x.password;"
    });
    const map = createEmptyProjectMap("generic");
    const issues = await runProjectMapConsistencyCheck({ workspaceRoot: root, map });
    expect(issues).toEqual([]);
  });

  it("treats one views module per Django package as distinct roles", async () => {
    const root = await makeWorkspace({
      "manage.py": "",
      "shop/views.py": "",
      "shop/api/views.py": ""
    });
    let map = createEmptyProjectMap("django");
    map = upsertEntry(map, {
      path: "shop/views.py",
      status: "exists",
      role: "django.views.module"
    });
    map = upsertEntry(map, {
      path: "shop/api/views.py",
      status: "exists",
      role: "django.views.module"
    });
    const issues = await runProjectMapConsistencyCheck({ workspaceRoot: root, map });
    expect(issues.some((i) => i.code === "duplicate-role")).toBe(false);
  });

  it("reports a duplicate among existing files as a warning, not a blocking error", async () => {
    const root = await makeWorkspace({ "js/app.js": "", "js/main.js": "" });
    let map = createEmptyProjectMap("generic");
    map = upsertEntry(map, { path: "js/app.js", status: "exists", role: "game.entry" });
    map = upsertEntry(map, { path: "js/main.js", status: "exists", role: "game.entry" });
    const issues = await runProjectMapConsistencyCheck({ workspaceRoot: root, map });
    expect(issues.find((i) => i.code === "duplicate-role")?.severity).toBe("warning");
  });

  it("does not duplicate-role a deleted js/main.js against a living path", async () => {
    const root = await makeWorkspace({
      "index.html": "<!doctype html>",
      "js/app.js": "export {}",
      "js/main.js": "export {}"
    });
    let map = createEmptyProjectMap("generic");
    map = upsertEntry(map, { path: "js/app.js", status: "exists", role: "game.entry" });
    map = upsertEntry(map, { path: "js/main.js", status: "exists", role: "game.entry" });
    await saveProjectMap(root, map);

    const { rm } = await import("node:fs/promises");
    await rm(path.join(root, "js/main.js"));

    const stale = await runProjectMapConsistencyCheck({ workspaceRoot: root, map });
    expect(stale.some((i) => i.code === "duplicate-role")).toBe(false);

    const check = JSON.parse(await handleProjectMapTool(root, { action: "check" })) as {
      ok: boolean;
      issues?: Array<{ code: string }>;
    };
    expect(check.ok).toBe(true);
    expect(check.issues?.some((i) => i.code === "duplicate-role")).toBeFalsy();

    const saved = (await loadProjectMap(root))!;
    expect(saved.entries.some((e) => e.path === "js/main.js")).toBe(false);
    expect(saved.entries.find((e) => e.path === "js/app.js")?.role).toBe("game.entry");
  });
});

describe("markPathsAfterWrites", () => {
  it("records written paths as exists in map", async () => {
    const root = await makeWorkspace();
    await saveProjectMap(root, createEmptyProjectMap());

    const newFile = path.join(root, "src/new.ts");
    await mkdir(path.dirname(newFile), { recursive: true });
    await writeFile(newFile, "export {}", "utf8");
    await markPathsAfterWrites(root, ["src/new.ts"]);

    const updated = await loadProjectMap(root);
    expect(updated?.entries.find((e) => e.path === "src/new.ts")?.status).toBe("exists");
  });
});

describe("syncProjectMapFromDisk", () => {
  it("drops a deleted file instead of keeping it as an intended file", async () => {
    const root = await makeWorkspace({ "scripts/check.py": "print(1)", "src/app.ts": "" });
    let map = createEmptyProjectMap("generic");
    map = upsertEntry(map, { path: "scripts/check.py", status: "exists" });
    map = upsertEntry(map, { path: "src/app.ts", status: "exists" });
    map = upsertEntry(map, { path: "vendor/**", status: "forbidden" });
    const { rm } = await import("node:fs/promises");
    await rm(path.join(root, "scripts/check.py"));

    map = await syncProjectMapFromDisk(root, map);
    expect(map.entries.map((e) => e.path)).toEqual(["src/app.ts", "vendor/**"]);
  });

  it("drops a file entry whose path became a directory", async () => {
    const root = await makeWorkspace();
    let map = createEmptyProjectMap("nextjs-app-router");
    map = upsertEntry(map, { path: "src/app/page.tsx", status: "exists" });
    await mkdir(path.join(root, "src/app/page.tsx"), { recursive: true });

    map = await syncProjectMapFromDisk(root, map);
    expect(map.entries).toEqual([]);
  });
});

describe("ensureProjectMap path hygiene", () => {
  it("strips invalid paths when loading map", async () => {
    const root = await makeWorkspace();
    const polluted = createEmptyProjectMap("nextjs-app-router");
    polluted.entries.push(
      { path: "/sw.js", status: "exists" },
      { path: "src/app/page.tsx", status: "exists" }
    );
    await saveProjectMap(root, polluted);

    const loaded = await loadProjectMap(root);
    expect(loaded?.entries.some((e) => e.path === "/sw.js")).toBe(false);
    expect(loaded?.entries.some((e) => e.path === "src/app/page.tsx")).toBe(true);
  });

  it("drops planned entries left by older maps on load", async () => {
    const root = await makeWorkspace();
    await mkdir(path.join(root, ".mokun"), { recursive: true });
    await writeFile(
      path.join(root, PROJECT_MAP_JSON_REL),
      JSON.stringify({
        version: 1,
        updatedAt: "2026-01-01T00:00:00.000Z",
        conventions: { strictPlan: true },
        entries: [
          { path: "kontakt.html", status: "planned" },
          { path: "index.html", status: "exists" }
        ]
      }),
      "utf8"
    );

    const loaded = await loadProjectMap(root);
    expect(loaded?.entries.map((e) => e.path)).toEqual(["index.html"]);
    expect(loaded?.conventions).toEqual({});
  });
});

describe("formatProjectMapPrompt", () => {
  it("includes canonical paths and packages", () => {
    const map = createEmptyProjectMap("monorepo-node");
    map.conventions.canonicalPaths = { "auth.login": "packages/web/src/app/login/page.tsx" };
    map.packages = [{ name: "@app/web", root: "packages/web", stack: "react-spa" }];
    const prompt = formatProjectMapPrompt(map);
    expect(prompt).toContain("auth.login");
    expect(prompt).toContain("packages/web");
  });

  it("uses advisory layout copy on capable serving class", () => {
    const map = createEmptyProjectMap("nextjs-app-router");
    map.conventions.canonicalPaths = { "auth.login": "src/app/(auth)/login/page.tsx" };
    map.conventions.forbiddenPaths = ["src/app/login/page.tsx"];
    const prompt = formatProjectMapPrompt(map, "local_capable");
    expect(prompt).toContain("Suggested canonical paths");
    expect(prompt).toContain("Discouraged paths");
    expect(prompt).toContain(`workspace_verify_project\` with checks: ["contract"]`);
  });
});

describe("renderProjectMapMarkdown", () => {
  it("renders status icons and package tags", () => {
    const map = createEmptyProjectMap();
    map.entries.push({ path: "a.ts", status: "forbidden", package: "packages/web" });
    const md = renderProjectMapMarkdown(map);
    expect(md).toContain("✗ `a.ts`");
    expect(md).toContain("[packages/web]");
  });
});
