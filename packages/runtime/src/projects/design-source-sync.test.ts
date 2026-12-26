import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { listProjectArtifactPreviews } from "../chat/chat-artifact-previews.js";
import { readSystemSync } from "../design/design-system-drift.js";

import { updateChatProject } from "./chat-project-admin.js";
import { findChatProject } from "../chat/chat-project-index.js";
import type { ProjectRecord } from "../chat/chat-project-types.js";
import { openRepoInDesign } from "./design-to-chat.js";
import { designSourcePlan, syncDesignSources, touchesDesignSources } from "./design-source-sync.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = makeTempDirSync("mokun-design-source-sync-");
  dirs.push(dir);
  return dir;
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const read = (file: string) => readFileSync(file, "utf8");

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function stagePack(): string {
  const dir = tempDir();
  write(
    path.join(dir, "index.json"),
    JSON.stringify({
      outputTypes: { auto: { skill: "design-auto" } },
      templates: [],
      designSystems: [{ id: "minimal" }]
    })
  );
  write(path.join(dir, "design-systems", "minimal", "DESIGN.md"), "# minimal\n");
  return dir;
}

const BADGE = `export function Badge({ tone }: { tone: "info" | "warn" }) {
  return <span className="badge" role="status">Badge</span>;
}
`;
const CHIP = `export function Chip() {
  return <i className="chip">Chip</i>;
}
`;

/** An invented codebase "Pond UI" that keeps its own design system with a component catalog. */
function pond(root: string, tracked: boolean): void {
  write(
    path.join(root, "package.json"),
    JSON.stringify({ name: "@pond/ui", main: "./src/index.ts" })
  );
  write(
    path.join(root, "src", "index.ts"),
    'export { Badge } from "./Badge";\nexport { Chip } from "./Chip";\n'
  );
  write(path.join(root, "src", "Badge.tsx"), BADGE);
  write(path.join(root, "src", "Chip.tsx"), CHIP);
  write(path.join(root, "src", "notes.ts"), "export const notes = 1;\n");
  write(path.join(root, "DESIGN.md"), "# Pond system\n");
  write(
    path.join(root, "design-system", "tokens.css"),
    ":root { --brand: #d2691e; --gap: 8px; }\n"
  );
  const entry = (id: string, title: string) => ({
    id,
    title,
    layout: "",
    html: `components/${id}.html`,
    contains: { text: 0, shapes: 0, pictures: 0, icons: [], tables: 0, charts: 0, groups: 0 },
    notes: ["described from the source"],
    source: `src/${title}.tsx`,
    // A component built from more than its own module records the files and what they held.
    ...(tracked && id === "badge"
      ? {
          inputs: [
            { file: "src/Badge.tsx", hash: "0123456789abcdef" },
            { file: "src/tone.ts", hash: "fedcba9876543210" }
          ]
        }
      : {})
  });
  write(
    path.join(root, "design-system", "components.json"),
    JSON.stringify([entry("badge", "Badge"), entry("chip", "Chip")])
  );
  write(
    path.join(root, "design-system", "components", "badge.html"),
    '<span class="badge" data-component="badge">Badge</span>\n'
  );
  write(
    path.join(root, "design-system", "components", "chip.html"),
    '<i class="chip" data-component="chip">Chip</i>\n'
  );
}

function setup(tracked = false) {
  vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
  const configDir = tempDir();
  const repo = path.join(tempDir(), "pond");
  pond(repo, tracked);
  if (tracked) write(path.join(repo, "src", "tone.ts"), 'export const tone = "info";\n');
  const project = openRepoInDesign(configDir, { workspaceRoot: repo }).project!;
  const record = (): ProjectRecord => findChatProject(configDir, project.id)!;
  const page = (name: string, html: string, mtimeSeconds: number): void => {
    const file = path.join(
      project.workspaceRoot,
      "chats",
      "sess-a",
      "artifacts",
      name,
      "index.html"
    );
    write(file, html);
    utimesSync(file, mtimeSeconds, mtimeSeconds);
  };
  const drifts = () =>
    new Map(
      listProjectArtifactPreviews(project.workspaceRoot).units.flatMap((unit) =>
        unit.pages.map((entry) => [entry.ref, entry.drift] as const)
      )
    );
  return { configDir, repo, project, record, page, drifts };
}

/** A page that took the badge component and reads the brand token, and one that uses neither. */
const USES =
  '<span class="badge" data-component="badge">Badge</span><p style="color:var(--brand)">x</p>';
const ONLY_CHIP = '<i class="chip" data-component="chip">Chip</i>';

describe("a design that holds a repo's system", () => {
  it("is tied to the repo and starts from its hashes, so a first sync changes nothing", async () => {
    const { configDir, repo, record, project } = setup();
    expect(record().design?.repoSystem).toBe(repo);
    const state = readSystemSync(project.workspaceRoot);
    expect(state.system).toBeTruthy();
    expect(Object.keys(state.components).sort()).toEqual(["badge", "chip"]);

    const outcome = await syncDesignSources(configDir, record(), { toolchain: null });
    expect(outcome).toMatchObject({ copied: false, written: false, rebuilt: [] });
    expect(outcome?.drift).toEqual({ components: [], tokens: [] });
  });

  it("copies a changed token again and flags the pages that read it", async () => {
    const { configDir, repo, record, project, page, drifts } = setup();
    page("home", USES, 1_000);
    page("chips", ONLY_CHIP, 1_000);
    write(
      path.join(repo, "design-system", "tokens.css"),
      ":root { --brand: #1e69d2; --gap: 8px; }\n"
    );

    const outcome = await syncDesignSources(configDir, record(), { toolchain: null });

    expect(outcome).toMatchObject({ copied: true, written: true });
    expect(outcome?.drift).toEqual({ components: [], tokens: ["brand"] });
    expect(read(path.join(project.workspaceRoot, "design-system", "tokens.css"))).toContain(
      "#1e69d2"
    );
    expect(drifts().get("artifacts/home/index.html")).toEqual({
      components: [],
      tokens: ["brand"]
    });
    expect(drifts().get("artifacts/chips/index.html")).toBeUndefined();
    // The repo itself is only read.
    expect(read(path.join(repo, "design-system", "tokens.css"))).toContain("#1e69d2");
    expect(existsSync(path.join(repo, ".mokun-system-sync.json"))).toBe(false);
    // Nothing more to do on the next sync.
    expect(await syncDesignSources(configDir, record(), { toolchain: null })).toMatchObject({
      copied: false,
      written: false
    });
  });

  it("rebuilds only the component whose source changed and flags its pages", async () => {
    const { configDir, repo, record, project, page, drifts } = setup();
    page("home", USES, 1_000);
    page("chips", ONLY_CHIP, 1_000);
    const chipBefore = read(
      path.join(project.workspaceRoot, "design-system", "components", "chip.html")
    );
    write(
      path.join(repo, "src", "Badge.tsx"),
      BADGE.replace("<span", "<strong").replace("</span>", "</strong>")
    );

    const outcome = await syncDesignSources(configDir, record(), { toolchain: null });

    expect(outcome).toMatchObject({ copied: false, rebuilt: ["badge"], pending: [] });
    expect(outcome?.drift).toEqual({ components: ["badge"], tokens: [] });
    const system = path.join(project.workspaceRoot, "design-system");
    expect(read(path.join(system, "components", "badge.html"))).toContain("<strong");
    expect(read(path.join(system, "components", "badge.html"))).toContain('data-component="badge"');
    expect(read(path.join(system, "components", "chip.html"))).toBe(chipBefore);
    expect(drifts().get("artifacts/home/index.html")).toEqual({
      components: ["badge"],
      tokens: []
    });
    expect(drifts().get("artifacts/chips/index.html")).toBeUndefined();
  });

  it("flags a component and its pages when a file it was built from changes", async () => {
    const { configDir, repo, record, page, drifts } = setup(true);
    page("home", USES, 1_000);
    page("chips", ONLY_CHIP, 1_000);
    const plan = designSourcePlan(configDir, record())!;
    expect(plan.sources.has("src/tone.ts")).toBe(true);
    expect(
      touchesDesignSources(plan, { root: repo, paths: ["src/tone.ts"], overflow: false })
    ).toBe(true);

    // The catalog says the snippet was built from other bytes than the file holds now.
    const first = await syncDesignSources(configDir, record(), { toolchain: null });
    expect(first?.drift.components).toEqual(["badge"]);
    expect(drifts().get("artifacts/home/index.html")).toEqual({
      components: ["badge"],
      tokens: []
    });
    expect(drifts().get("artifacts/chips/index.html")).toBeUndefined();
  });

  it("rebuilds a component again after a system copy put the repo's snippet back", async () => {
    const { configDir, repo, record, project } = setup();
    write(
      path.join(repo, "src", "Badge.tsx"),
      BADGE.replace("<span", "<strong").replace("</span>", "</strong>")
    );
    await syncDesignSources(configDir, record(), { toolchain: null });
    write(
      path.join(repo, "design-system", "tokens.css"),
      ":root { --brand: #00aa00; --gap: 8px; }\n"
    );

    const outcome = await syncDesignSources(configDir, record(), { toolchain: null });

    expect(outcome).toMatchObject({ copied: true, rebuilt: ["badge"] });
    expect(
      read(path.join(project.workspaceRoot, "design-system", "components", "badge.html"))
    ).toContain("<strong");
  });

  it("flags a page only while it is older than the change", async () => {
    const { configDir, repo, record, page, drifts } = setup();
    write(
      path.join(repo, "design-system", "tokens.css"),
      ":root { --brand: #1e69d2; --gap: 8px; }\n"
    );
    await syncDesignSources(configDir, record(), { toolchain: null, now: () => 5_000_000 });
    page("fresh", USES, 9_000);
    page("stale", USES, 1_000);
    expect(drifts().get("artifacts/fresh/index.html")).toBeUndefined();
    expect(drifts().get("artifacts/stale/index.html")).toBeDefined();
  });

  it("is left alone once the design picked another system", async () => {
    const { configDir, repo, record, project } = setup();
    updateChatProject(configDir, {
      id: project.id,
      design: { outputType: "auto", designSystem: "minimal" }
    });
    expect(record().design?.repoSystem).toBeUndefined();
    write(
      path.join(repo, "design-system", "tokens.css"),
      ":root { --brand: #1e69d2; --gap: 8px; }\n"
    );

    expect(await syncDesignSources(configDir, record(), { toolchain: null })).toBeNull();
    expect(read(path.join(project.workspaceRoot, "DESIGN.md"))).toBe("# minimal\n");
  });

  it("keeps its tie through an unrelated edit of the design and loses it when the folder's system is asked for", () => {
    const { configDir, repo, record, project } = setup();
    updateChatProject(configDir, { id: project.id, name: "Pond mockups" });
    expect(record().design?.repoSystem).toBe(repo);
    updateChatProject(configDir, {
      id: project.id,
      design: { outputType: "auto", ownDesignSystem: false }
    });
    expect(record().design?.repoSystem).toBeUndefined();
  });

  it("does not follow a repo that is no longer attached", async () => {
    const { configDir, repo, record, project } = setup();
    updateChatProject(configDir, { id: project.id, readOnlyPaths: [] });
    write(
      path.join(repo, "design-system", "tokens.css"),
      ":root { --brand: #1e69d2; --gap: 8px; }\n"
    );
    expect(designSourcePlan(configDir, record())).toMatchObject({ repo: null, roots: [] });
    expect(await syncDesignSources(configDir, record(), { toolchain: null })).toMatchObject({
      copied: false,
      written: false
    });
    expect(read(path.join(project.workspaceRoot, "design-system", "tokens.css"))).toContain(
      "#d2691e"
    );
  });
});

describe("what a settled change means for a design", () => {
  it("reacts to the repo's system and to a component's source, and to nothing else", () => {
    const { configDir, repo, record } = setup();
    const plan = designSourcePlan(configDir, record())!;
    const batch = (paths: string[], overflow = false) => ({ root: repo, paths, overflow });
    expect(touchesDesignSources(plan, batch(["DESIGN.md"]))).toBe(true);
    expect(touchesDesignSources(plan, batch(["design-system/tokens.css"]))).toBe(true);
    expect(touchesDesignSources(plan, batch(["src/Badge.tsx"]))).toBe(true);
    expect(touchesDesignSources(plan, batch(["src/notes.ts", "README.md", "docs/a.css"]))).toBe(
      false
    );
    expect(touchesDesignSources(plan, batch([], true))).toBe(true);
    expect(
      touchesDesignSources(plan, { root: tempDir(), paths: ["DESIGN.md"], overflow: false })
    ).toBe(false);
  });

  it("never plans a design that holds no repo system and no code component", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const bare = path.join(tempDir(), "bare");
    write(path.join(bare, "src", "main.ts"), "export {};\n");
    const project = openRepoInDesign(configDir, { workspaceRoot: bare }).project!;
    expect(designSourcePlan(configDir, findChatProject(configDir, project.id)!)).toBeNull();
  });
});
