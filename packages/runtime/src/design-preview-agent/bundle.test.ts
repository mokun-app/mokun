import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  DESIGN_PREVIEW_AGENT_BUNDLE,
  DESIGN_PREVIEW_PAGE_COLORS,
  DESIGN_PREVIEW_PAGE_FUNCTIONS
} from "../tools/design-preview-agent-bundle.generated.js";

describe("design preview agent bundle", () => {
  it("is fresh — rebuild with `npm run design-preview:bundle` after editing the agent", async () => {
    const script = new URL("../../../../scripts/build-whiteboard-editor.mjs", import.meta.url).href;
    const built = (await import(script)) as {
      buildDesignPreviewAgentBundle(): Promise<string>;
      buildDesignPreviewPageFunctions(): Promise<Record<string, string>>;
      buildDesignPreviewPageColors(): Promise<Record<string, string>>;
    };
    const bundle = await built.buildDesignPreviewAgentBundle();
    const functions = await built.buildDesignPreviewPageFunctions();
    expect(
      bundle === DESIGN_PREVIEW_AGENT_BUNDLE,
      "design-preview-agent-bundle.generated.ts is stale: run npm run design-preview:bundle"
    ).toBe(true);
    expect(functions).toEqual(DESIGN_PREVIEW_PAGE_FUNCTIONS);
    expect(await built.buildDesignPreviewPageColors()).toEqual(DESIGN_PREVIEW_PAGE_COLORS);
  }, 60_000);

  it("is the agent the Mac client embeds — rebuild with `npm run design-preview:bundle`", async () => {
    const script = new URL("../../../../scripts/build-whiteboard-editor.mjs", import.meta.url).href;
    const built = (await import(script)) as {
      DESIGN_PREVIEW_AGENT_SWIFT: string;
      spliceDesignPreviewAgentSwift(source: string, bundle: string): string;
    };
    const swift = readFileSync(built.DESIGN_PREVIEW_AGENT_SWIFT, "utf8");
    expect(
      built.spliceDesignPreviewAgentSwift(swift, DESIGN_PREVIEW_AGENT_BUNDLE) === swift,
      "DesignPreviewAgent.swift carries a stale agent: run npm run design-preview:bundle"
    ).toBe(true);
  });

  it("serialises every page function as a self-contained function expression", () => {
    for (const [name, source] of Object.entries(DESIGN_PREVIEW_PAGE_FUNCTIONS)) {
      expect(source.startsWith(`function ${name}(`), name).toBe(true);
      // Parses on its own: nothing it needs lives outside its body.
      expect(() => new Function(`return (${source});`), name).not.toThrow();
    }
  });
});
