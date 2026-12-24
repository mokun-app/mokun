import { describe, expect, it } from "vitest";

import { CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS } from "../agent/code-surface-policy.js";
import { handleGitTool } from "./definitions/handlers/git-tool-handlers.js";
import { handleShellTool } from "./definitions/handlers/shell-tool-handlers.js";
import { handleWebTool } from "./definitions/handlers/web-tool-handlers.js";
import {
  FRONTDOOR_DELEGATES,
  FRONTDOOR_SELECTORS,
  rewriteDelegatedLegacyError,
  runFrontdoorDelegate
} from "./frontdoor-delegation.js";
import { SHELL_TASK_ACTION_HANDLERS } from "./shell/shell-task-actions.js";
import { resolveFrontdoorName } from "./tool-selectors.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const LEGACY = [...CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS];

function namesLegacyTool(text: string): string[] {
  return LEGACY.filter((name) => new RegExp(`\\b${name}\\b`, "u").test(text));
}

describe("frontdoor resolver", () => {
  const cases = FRONTDOOR_SELECTORS.flatMap((front) =>
    front.keys.flatMap((key) =>
      Object.entries(front.handlers).map(([selector, handler]) => ({
        front,
        key,
        selector,
        handler
      }))
    )
  );

  it("covers every frontdoor action: object, JSON string, case and whitespace all resolve alike", () => {
    expect(cases.length).toBeGreaterThan(10);
    for (const { front, key, selector, handler } of cases) {
      const args = { [key]: ` ${selector.toUpperCase()} ` };
      expect(resolveFrontdoorName(front, front.tool, args)).toBe(handler);
      expect(resolveFrontdoorName(front, front.tool, JSON.stringify(args))).toBe(handler);
      expect(resolveFrontdoorName(front, handler, args)).toBe(handler);
    }
  });

  it("keeps the frontdoor name for an unknown, inherited or missing selector and for malformed args", () => {
    for (const front of FRONTDOOR_SELECTORS) {
      const key = front.keys[0]!;
      for (const args of [{ [key]: "nope" }, { [key]: "constructor" }, {}, "{", "[1]", undefined]) {
        expect(resolveFrontdoorName(front, front.tool, args)).toBe(front.tool);
      }
    }
  });

  it("lets an alias key decide when the first selector is null or empty", () => {
    const navigate = FRONTDOOR_SELECTORS.find((front) => front.tool === "workspace_navigate")!;
    expect(
      resolveFrontdoorName(navigate, "workspace_navigate", { mode: null, action: "symbol" })
    ).toBe("workspace_read_symbol");
  });
});

describe("frontdoor delegation seam", () => {
  it("has a row for every legacy handler a code frontdoor resolves to", () => {
    const delegated = [
      ...Object.values(SHELL_TASK_ACTION_HANDLERS),
      "web_collect",
      "web_scrape",
      "workspace_read_skeleton"
    ];
    expect(delegated.filter((name) => !(name in FRONTDOOR_DELEGATES))).toEqual([]);
    for (const shape of Object.values(FRONTDOOR_DELEGATES))
      expect(namesLegacyTool(shape)).toEqual([]);
  });

  it("restates thrown and failure errors in frontdoor vocabulary and never touches success", async () => {
    expect(rewriteDelegatedLegacyError("shell_read requires task_id", "shell_read")).toBe(
      "shell_task action=read requires task_id"
    );
    await expect(
      runFrontdoorDelegate("shell_wait", async () => {
        throw new Error("shell_wait requires task_id");
      })
    ).rejects.toThrow("shell_task action=wait requires task_id");
    const success = JSON.stringify({ success: true, output: "docs mention web_collect" });
    expect(await runFrontdoorDelegate("web_collect", async () => success)).toBe(success);
  });

  it("shell_task: a malformed delegated call errors as shell_task", async () => {
    const root = makeTempDirSync("mokun-frontdoor-");
    const error = await handleShellTool("shell_task", root, { action: "read" }).then(
      () => "",
      (e: unknown) => (e instanceof Error ? e.message : String(e))
    );
    expect(error).toBe("shell_task action=read requires task_id");
  });

  it("git: errors speak the frontdoor's own vocabulary", async () => {
    const root = makeTempDirSync("mokun-frontdoor-");
    const badOperation = await handleGitTool("git", root, {
      action: "pr_review",
      operation: "rename"
    });
    expect(badOperation).toContain(
      "git action=pr_review requires operation fetch_comments|create|checks|ci_logs"
    );
    const missing = (await handleGitTool("git", root, { action: "add" })) ?? "";
    expect(missing).toContain("git requires action status|diff|log|commit|push|pr_review");
    expect(namesLegacyTool(missing)).toEqual([]);
  });

  it("web_fetch: collect/scrape errors name the web_fetch mode", async () => {
    const root = makeTempDirSync("mokun-frontdoor-");
    const collect =
      (await handleWebTool("web_fetch", root, { mode: "collect" }, {} as never)) ?? "";
    expect(collect).toContain("web_fetch mode=collect requires `url` or `urls`");
    const scrape = (await handleWebTool("web_fetch", root, { mode: "scrape" }, {} as never)) ?? "";
    expect(scrape).toContain("web_fetch mode=scrape requires an http(s) `url`.");
    expect([...namesLegacyTool(collect), ...namesLegacyTool(scrape)]).toEqual([]);
  });
});
