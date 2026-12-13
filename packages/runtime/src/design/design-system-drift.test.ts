import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { AmbientInputStore } from "../agent/context-epoch/ambient-inputs.js";
import { createDesignSystemContextSource } from "../agent/context-epoch/sources/design-system.js";
import { listProjectArtifactPreviews } from "../chat/chat-artifact-previews.js";
import {
  MAX_DRIFT_NAMES,
  pageDrift,
  readSystemSync,
  withSystemChanges,
  writeSystemSync,
  type SystemChange
} from "./design-system-drift.js";
import { loadProjectDesignSystem } from "./project-design-system.js";

const change = (kind: SystemChange["kind"], name: string, at: number): SystemChange => ({
  kind,
  name,
  at
});

const page = `<!doctype html><style>.a{color:var(--accent);margin:var( --space-2 )}</style>
<button data-component="button" class="btn">Go</button><span data-component='badge'>New</span>`;

describe("pageDrift", () => {
  const changes = [
    change("component", "button", 2_000),
    change("component", "card", 2_000),
    change("token", "accent", 2_000),
    change("token", "radius", 2_000)
  ];

  it("names the changed components a page carries and the changed tokens it reads", () => {
    expect(pageDrift(page, 1_000, changes)).toEqual({
      components: ["button"],
      tokens: ["accent"]
    });
  });

  it("does not report a page written after the change, or one that uses none of it", () => {
    expect(pageDrift(page, 2_000, changes)).toBeNull();
    expect(pageDrift("<p>plain</p>", 1_000, changes)).toBeNull();
    expect(pageDrift(page, 1_000, [change("component", "badge-large", 2_000)])).toBeNull();
  });

  it("reads both quote styles of the mark", () => {
    expect(pageDrift(page, 1_000, [change("component", "badge", 2_000)])).toEqual({
      components: ["badge"],
      tokens: []
    });
  });
});

describe("sync state", () => {
  it("round-trips through the design's root and reads an absent or broken file as empty", () => {
    const root = makeTempDirSync("mokun-sync-state-");
    expect(readSystemSync(root)).toEqual({ components: {}, rebuilt: [], pending: [], changes: [] });
    const state = withSystemChanges(
      {
        system: "abc",
        components: { button: "h1" },
        rebuilt: ["button"],
        pending: [],
        changes: []
      },
      { components: ["button", "button"], tokens: ["accent"] },
      5_000
    );
    writeSystemSync(root, state);
    expect(readSystemSync(root)).toEqual(state);
    expect(state.changes.map((entry) => entry.name)).toEqual(["button", "accent"]);
    writeFileSync(path.join(root, ".mokun-system-sync.json"), "{ not json");
    expect(readSystemSync(root).changes).toEqual([]);
  });

  it("keeps the notice's line bounded and ignores a sync that changed nothing", () => {
    const empty = { components: {}, rebuilt: [], pending: [], changes: [] };
    expect(withSystemChanges(empty, { components: [], tokens: [] }, 1)).toBe(empty);
    const many = Array.from({ length: MAX_DRIFT_NAMES + 5 }, (_, n) => `c${n}`);
    const state = withSystemChanges(empty, { components: many, tokens: [] }, 1);
    expect(state.latest?.components).toHaveLength(MAX_DRIFT_NAMES);
    expect(state.changes).toHaveLength(many.length);
  });
});

function design(): { project: string; session: string } {
  const project = makeTempDirSync("mokun-drift-design-");
  writeFileSync(
    path.join(project, ".mokun-chat-project.json"),
    JSON.stringify({ id: "d", design: { outputType: "website" } })
  );
  writeFileSync(path.join(project, "DESIGN.md"), "# Pebble\n");
  const session = path.join(project, "chats", "sess-1");
  const artifacts = path.join(session, "artifacts");
  mkdirSync(path.join(artifacts, "home"), { recursive: true });
  mkdirSync(path.join(artifacts, "about"), { recursive: true });
  writeFileSync(path.join(artifacts, "home", "index.html"), page);
  writeFileSync(path.join(artifacts, "about", "index.html"), "<p>no parts</p>");
  for (const file of ["home", "about"]) {
    utimesSync(path.join(artifacts, file, "index.html"), 1_000, 1_000);
  }
  return { project, session };
}

describe("drift on the preview listing and in the notice", () => {
  it("marks the pages that use a changed part, and no other", () => {
    const { project } = design();
    writeSystemSync(
      project,
      withSystemChanges(
        { components: {}, rebuilt: [], pending: [], changes: [] },
        { components: ["button"], tokens: ["accent"] },
        Date.now()
      )
    );
    const pages = listProjectArtifactPreviews(project).units.flatMap((unit) => unit.pages);
    const byRef = new Map(pages.map((entry) => [entry.ref, entry.drift]));
    expect(byRef.get("artifacts/home/index.html")).toEqual({
      components: ["button"],
      tokens: ["accent"]
    });
    expect(byRef.get("artifacts/about/index.html")).toBeUndefined();
  });

  it("lists nothing without a recorded change", () => {
    const { project } = design();
    const pages = listProjectArtifactPreviews(project).units.flatMap((unit) => unit.pages);
    expect(pages.every((entry) => entry.drift === undefined)).toBe(true);
  });

  it("changes the notice's version with a sync and tells what changed in the existing notice", () => {
    const { project, session } = design();
    const before = loadProjectDesignSystem(session)!;
    writeSystemSync(
      project,
      withSystemChanges(
        { components: {}, rebuilt: [], pending: [], changes: [] },
        { components: ["button"], tokens: ["accent"] },
        Date.now()
      )
    );
    const after = loadProjectDesignSystem(session)!;
    expect(after.version).not.toBe(before.version);
    expect(after.drift).toEqual({ components: ["button"], tokens: ["accent"] });
    const text = createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...after
    });
    expect(text).toContain("components button; tokens --accent");
    expect(
      createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
        present: true,
        ...before
      })
    ).not.toContain("source changed");
  });

  it("marks a component whose rebuild is pending as stale in the system and the notice", () => {
    const { project, session } = design();
    // The notice lists the components of a deck.
    writeFileSync(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ id: "d", design: { outputType: "deck" } })
    );
    const files = path.join(project, "design-system");
    mkdirSync(path.join(files, "components"), { recursive: true });
    writeFileSync(path.join(files, "components", "button.html"), "<button>x</button>");
    writeFileSync(
      path.join(files, "components.json"),
      JSON.stringify([
        {
          id: "button",
          title: "Button",
          layout: "",
          html: "components/button.html",
          contains: {},
          notes: [],
          source: "src/Button.tsx"
        }
      ])
    );
    const before = loadProjectDesignSystem(session)!;
    expect(before.components?.items.some((item) => item.stale)).toBe(false);
    writeSystemSync(project, {
      components: { button: "h1" },
      rebuilt: [],
      pending: ["button"],
      changes: []
    });
    const after = loadProjectDesignSystem(session)!;
    expect(after.version).not.toBe(before.version);
    expect(after.components?.items.map((item) => item.stale)).toEqual([true]);
    const text = createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...after
    });
    expect(text).toMatch(/button \([^)]*stale\)/);
    expect(text).toContain("the rebuild is pending");
  });
});
