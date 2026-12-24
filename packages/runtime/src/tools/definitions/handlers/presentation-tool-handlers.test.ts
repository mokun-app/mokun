import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { handlePresentationTool } from "./presentation-tool-handlers.js";
import { makeTempDir } from "@mokun/core/test-support";
import { officeSidecarPath } from "../../office-sidecar.js";
import {
  observedToolResultsFrom,
  runWithObservedToolResults
} from "../../../utils/tool-call-context.js";

async function tmpRoot(): Promise<string> {
  return await makeTempDir("mokun-pptx-tool-");
}

describe("create_presentation handler", () => {
  it("warns about slide figures the user never gave", async () => {
    const root = await tmpRoot();
    const history = [
      {
        role: "user",
        content: "Deck für Team Delta: Umsatz 4,2 Mio €, Wachstum 12 %, 3 neue Kunden."
      }
    ];
    const result = await runWithObservedToolResults(
      () => observedToolResultsFrom(history),
      async () =>
        JSON.parse(
          (await handlePresentationTool(
            "create_presentation",
            {
              title: "Q3",
              path: "presentations/q3.pptx",
              slides: [
                { layout: "title", title: "Q3 Review" },
                {
                  layout: "bullets",
                  title: "Ergebnisse",
                  bullets: [
                    { text: "Umsatz 4,2 Mio €" },
                    { text: "Marktanteil 38 %" },
                    { text: "Rund 2.400 Nutzer" }
                  ]
                }
              ]
            },
            { workspaceRoot: root }
          ))!
        ) as { success: boolean; warning?: string }
    );
    expect(result.success).toBe(true);
    expect(result.warning).toContain("Figures nobody gave: 38 %, 2.400");
    expect(result.warning).not.toContain("4,2");
  });

  it("names a title-only deck after the title the user gave", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handlePresentationTool(
        "create_presentation",
        { title: "Strategie 2026", slides: [{ layout: "title", title: "Strategie 2026" }] },
        { workspaceRoot: root }
      ))!
    ) as { success: boolean; path: string };
    expect(result.success).toBe(true);
    expect(result.path).toBe("artifacts/presentations/Strategie 2026.pptx");
  });

  it("ignores a dummy table on a bullets slide and returns inventory", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handlePresentationTool(
        "create_presentation",
        {
          title: "Fakten",
          path: "presentations/fakten.pptx",
          slides: [
            { layout: "title", title: "Dinosaurier" },
            {
              layout: "bullets",
              title: "Fakten",
              bullets: [{ text: "T-Rex hatte kräftige Kiefer" }],
              table: {
                columns: ["Spalte 1", "Spalte 2"],
                rows: [["Zelle 1", "Zelle 2"]],
                zebra: true
              }
            }
          ]
        },
        { workspaceRoot: root }
      ))!
    ) as {
      success: boolean;
      path: string;
      ignored: Array<{ keys: string[] }>;
      inventory: Array<{ index: number; type: string; preview: string }>;
      mutate: { applied: number; total: number };
    };
    expect(result.success).toBe(true);
    expect(result.inventory.map((entry) => entry.type)).toEqual(["title", "bullets"]);
    expect(result.ignored[0]?.keys).toEqual(["table"]);
    expect(result.mutate.total).toBe(2);

    const xml = execFileSync(
      "unzip",
      ["-p", path.join(root, result.path), "ppt/slides/slide2.xml"],
      {
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024
      }
    );
    expect(xml).not.toContain("Spalte 1");
    expect(xml).toContain("T-Rex");
  });

  it("append does not clobber themePreset and reports this-call fidelity", async () => {
    const root = await tmpRoot();
    const created = JSON.parse(
      (await handlePresentationTool(
        "create_presentation",
        {
          title: "Deck",
          path: "presentations/deck.pptx",
          themePreset: "aurora",
          slides: [{ layout: "title", title: "Deck" }]
        },
        { workspaceRoot: root }
      ))!
    ) as { success: boolean; path: string };
    expect(created.success).toBe(true);

    const appended = JSON.parse(
      (await handlePresentationTool(
        "create_presentation",
        {
          mode: "append",
          path: created.path,
          slides: [{ layout: "bullets", title: "Mehr", bullets: [{ text: "Punkt" }] }]
        },
        { workspaceRoot: root }
      ))!
    ) as {
      success: boolean;
      mode: string;
      _fidelity: { delivered: { slides: number }; total: { slides: number } };
      inventory: Array<{ type: string }>;
    };
    expect(appended.success).toBe(true);
    expect(appended.mode).toBe("append");
    expect(appended._fidelity.delivered.slides).toBe(1);
    expect(appended._fidelity.total.slides).toBe(2);
    expect(appended.inventory.map((entry) => entry.type)).toEqual(["title", "bullets"]);

    const sidecar = JSON.parse(
      await readFile(officeSidecarPath(path.join(root, created.path)), "utf8")
    ) as { spec: { title: string; themePreset?: string; slides: unknown[] } };
    expect(sidecar.spec.title).toBe("Deck");
    expect(sidecar.spec.themePreset).toBe("aurora");
    expect(sidecar.spec.slides).toHaveLength(2);
  });

  it("patch retitles a slide without dropping its bullets, and reports a bad index", async () => {
    const root = await tmpRoot();
    const call = async (args: Record<string, unknown>) =>
      JSON.parse(
        (await handlePresentationTool("create_presentation", args, { workspaceRoot: root }))!
      ) as {
        success: boolean;
        status: string;
        dropped: Array<{ reason: string }>;
        path: string;
      };
    const created = await call({
      title: "Strategie",
      path: "presentations/strategie.pptx",
      slides: [
        { layout: "title", title: "Strategie" },
        { layout: "bullets", title: "Markt", bullets: [{ text: "Neue Wettbewerber" }] }
      ]
    });
    const patched = await call({
      mode: "patch",
      path: created.path,
      patch: [
        { index: 1, slide: { title: "Marktanalyse 2027" } },
        { index: 9, slide: { title: "X" } }
      ]
    });
    expect(patched.status).toBe("partial");
    expect(patched.dropped.map((item) => item.reason)).toEqual([
      'patch index 9 is past the last slide (inventory 0–1); use mode "append" to add at the end'
    ]);
    const sidecar = JSON.parse(
      await readFile(officeSidecarPath(path.join(root, created.path)), "utf8")
    ) as {
      spec: { slides: Array<{ layout: string; title: string; bullets?: Array<{ text: string }> }> };
    };
    expect(sidecar.spec.slides[1]).toMatchObject({
      layout: "bullets",
      title: "Marktanalyse 2027",
      bullets: [{ text: "Neue Wettbewerber" }]
    });
  });

  it("deletes a slide from a patch sent without mode (the call can only mean a patch)", async () => {
    const root = await tmpRoot();
    const call = async (args: Record<string, unknown>) =>
      JSON.parse(
        (await handlePresentationTool("create_presentation", args, { workspaceRoot: root }))!
      ) as {
        success: boolean;
        path: string;
        message: string;
        applied?: Array<{ index: number; action: string; preview?: string }>;
      };
    const created = await call({
      title: "Plan",
      path: "presentations/plan.pptx",
      slides: [
        { layout: "title", title: "Plan" },
        { layout: "bullets", title: "Alt", bullets: [{ text: "weg damit" }] },
        { layout: "bullets", title: "Neu", bullets: [{ text: "bleibt" }] }
      ]
    });
    const patched = await call({ path: created.path, patch: [{ index: 1, delete: true }] });
    expect(patched.success).toBe(true);
    // The result names what the index hit, so an off-by-one is visible at once.
    expect(patched.applied).toEqual([{ index: 1, action: "deleted", preview: "Alt" }]);
    expect(patched.message).toContain('Changed (inventory index): deleted slide 1 "Alt".');
    const sidecar = JSON.parse(
      await readFile(officeSidecarPath(path.join(root, created.path)), "utf8")
    ) as { spec: { slides: Array<{ title: string }> } };
    expect(sidecar.spec.slides.map((slide) => slide.title)).toEqual(["Plan", "Neu"]);
  });

  it("returns null for other tool names", async () => {
    expect(
      await handlePresentationTool("create_document", {}, { workspaceRoot: "/tmp" })
    ).toBeNull();
  });
});
