import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  shouldArmBehavioralVerify,
  prepareBehavioralBugRecovery,
  buildVerifyThrashRecoveryMode
} from "./behavioral-bug-policy.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("behavioral bug policy", () => {
  it("arms the behavioral bug note from TaskHarnessContext, not the verb fix", () => {
    const polish = "please use the impeccable skill to refine and fix and enhance the design";
    expect(
      shouldArmBehavioralVerify({
        userMessage: polish,
        taskHarness: { actClass: "bounded_act", occupancy: "existing" }
      })
    ).toBe(false);
    expect(
      shouldArmBehavioralVerify({
        userMessage: "the purple buttons are unreadable",
        taskHarness: { actClass: "bug_report", occupancy: "existing" }
      })
    ).toBe(true);
    expect(
      shouldArmBehavioralVerify({
        userMessage: "the layout is overlapping on the hero",
        taskHarness: { actClass: "bounded_act", occupancy: "existing" }
      })
    ).toBe(false);
    expect(
      shouldArmBehavioralVerify({
        userMessage: "the layout is overlapping on the hero",
        taskHarness: { actClass: "bug_report", occupancy: "existing" }
      })
    ).toBe(true);
    expect(
      shouldArmBehavioralVerify({
        userMessage: "the layout is overlapping on the hero",
        taskHarness: { actClass: "bounded_act", occupancy: "empty" }
      })
    ).toBe(false);
  });

  it("requires evidence without auto-saving genre keyboard regressions", async () => {
    const root = await makeTempDir("mokun-behavioral-bug-");
    await writeFile(
      path.join(root, "index.html"),
      `<!doctype html><canvas></canvas><button>Start</button><script>
let gameState = 'title';
let player = { x: 1, y: 1, vy: 0 };
addEventListener('keydown', () => {});
requestAnimationFrame(() => {});
</script>`,
      "utf8"
    );
    try {
      const prepared = await prepareBehavioralBugRecovery({
        workspaceRoot: root,
        userMessage: "Please fix that left and right are currently swapped.",
        taskHarness: { actClass: "bug_report", occupancy: "existing" }
      });
      const prompt = prepared?.prompt;
      expect(prompt).toContain("Reproduce the reported behavior before editing");
      expect(prompt).toContain("Screenshots are optional");
      expect(prompt).not.toContain("canvas-directional-controls");
      expect(prompt).toContain("index.html");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("writes the layer note for layout complaints and arms no mode", async () => {
    const root = await makeTempDir("mokun-visual-bug-");
    await writeFile(
      path.join(root, "index.html"),
      "<html><body><button>Go</button></body></html>",
      "utf8"
    );
    try {
      const prepared = await prepareBehavioralBugRecovery({
        workspaceRoot: root,
        userMessage: "The stem is upside down and looks cut off",
        taskHarness: { actClass: "bug_report", occupancy: "existing" }
      });
      expect(prepared).not.toHaveProperty("mode");
      expect(prepared?.prompt).toContain("Screenshots are optional");
      expect(prepared?.prompt).toContain("workspace_browser_verify");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("names an HTML subject for generic bug hunts (not only visual)", async () => {
    const root = await makeTempDir("mokun-html-bug-hunt-");
    await writeFile(
      path.join(root, "tower-defense.html"),
      "<!doctype html><html><body><canvas></canvas><script>requestAnimationFrame(()=>{})</script></body></html>",
      "utf8"
    );
    try {
      const prepared = await prepareBehavioralBugRecovery({
        workspaceRoot: root,
        userMessage: "please check the code for bugs and fix them",
        taskHarness: { actClass: "bug_report", occupancy: "existing" }
      });
      expect(prepared?.prompt).toContain("Prefer html_path `tower-defense.html`");
      expect(prepared?.prompt).toContain("Do not re-open the file via shell");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("does not route an explicitly mentioned non-HTML source through a sole-root browser page", async () => {
    const root = await makeTempDir("mokun-non-html-bug-hunt-");
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(path.join(root, "index.html"), "<html><body></body></html>", "utf8");
    await writeFile(path.join(root, "src/main.py"), "def save(): pass\n", "utf8");
    try {
      const prepared = await prepareBehavioralBugRecovery({
        workspaceRoot: root,
        userMessage: "README.md notes that the save crash is in src/main.py; please fix the bug.",
        taskHarness: { actClass: "bug_report", occupancy: "existing" }
      });
      expect(prepared?.prompt).toContain("project's own runner");
      expect(prepared?.prompt).not.toContain("workspace_browser_verify");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("does not install the behavioral bug note for OmniTool polish language", async () => {
    const root = await makeTempDir("mokun-omnitool-bug-");
    await writeFile(path.join(root, "index.html"), "<html><body></body></html>", "utf8");
    try {
      const prepared = await prepareBehavioralBugRecovery({
        workspaceRoot: root,
        userMessage: "please use the impeccable skill to refine and fix and enhance the design",
        taskHarness: { actClass: "bounded_act", occupancy: "existing" }
      });
      expect(prepared).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it("builds verify_thrash modes for fixation", () => {
    expect(buildVerifyThrashRecoveryMode({ ladderSatisfied: true }).requiredNextAction).toBe(
      "finish_with_done"
    );
    expect(buildVerifyThrashRecoveryMode({}).requiredNextAction).toBe("repair_current_file");
    expect(buildVerifyThrashRecoveryMode({ htmlPath: "index.html" }).suggestedTools).toEqual([
      "workspace_read"
    ]);
  });
});
