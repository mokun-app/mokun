import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { RenderedPageInspection } from "../../tools/browser-verify/render-export.js";
import {
  observedToolResultsFrom,
  runWithObservedToolResults
} from "../../tools/tool-call-context.js";
import {
  designRenderFindings,
  formatRenderCheckFindings,
  openedDesignMedium,
  runChatHtmlRenderCheck
} from "./chat-html-render-check.js";

function page(root: string, rel: string, html: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), html);
}

const clean: RenderedPageInspection = {
  errors: [],
  overflowWidths: [],
  emptyPanels: [],
  blankWidths: [],
  blockedRequests: [],
  failedLoads: [],
  missingFiles: [],
  lowContrast: []
};

describe("chat HTML render check", () => {
  it("names figures nobody gave, with or without Chromium, and leaves the given ones", async () => {
    const root = makeTempDirSync("mokun-render-check-");
    const html = `<!doctype html><html lang="de"><body><h1>GießFix</h1><p>3,99 € pro Monat, 7 Tage testen</p>
      <div><strong>12.000+</strong> Pflanzenretter</div><div>4,9</div><p>98 % sagen: sieht besser aus</p></body></html>`;
    page(root, "artifacts/g/index.html", html);
    const writes = [{ path: "artifacts/g/index.html", tool: "workspace_create" }];
    const history = [
      {
        role: "user",
        content: "Landingpage für GießFix. 3,99 € pro Monat, 7 Tage kostenlos testen."
      }
    ];
    const reports: string[] = [];
    const outcomes: string[] = [];
    for (const inspect of [async () => clean, async () => null]) {
      page(
        root,
        "artifacts/g/index.html",
        html.replace("</body>", `<!-- ${reports.length} --></body>`)
      );
      await runWithObservedToolResults(
        () => observedToolResultsFrom(history),
        () =>
          runChatHtmlRenderCheck({
            runKey: {},
            workspaceRoot: root,
            writes,
            report: (message) => reports.push(message),
            inspect,
            onChecked: (subject, outcome, findings) => outcomes.push(`${outcome}:${findings}`)
          })
      );
    }
    expect(reports).toHaveLength(2);
    for (const report of reports) {
      expect(report).toContain("figures nobody gave: 12.000, 4,9, 98 %");
      expect(report).not.toContain("3,99");
    }
    expect(outcomes).toEqual(["findings:3", "findings:3"]);
  });

  it("says nothing about figures when the page only shows what the brief gave", () => {
    expect(formatRenderCheckFindings("a.html", clean, [], [], null, [])).toBe("");
    expect(formatRenderCheckFindings("a.html", clean, [], [], null, ["12.000"])).toContain(
      "figures nobody gave: 12.000"
    );
  });

  it("checks complete pages once per version and skips partial and renderer-owned writes", async () => {
    const root = makeTempDirSync("mokun-render-check-");
    page(root, "artifacts/a/a.html", "<html><body>done</body></html>\n");
    page(root, "artifacts/b/b.html", "<html><body>first chunk");
    page(root, "artifacts/c/c.html", "<html></html>");
    const inspect = vi.fn(async () => ({ ...clean, errors: ["boom is not defined"] }));
    const report = vi.fn();
    const runKey = {};
    const writes = [
      { path: "artifacts/a/a.html", tool: "workspace_append" },
      { path: "artifacts/b/b.html", tool: "workspace_create" },
      { path: "artifacts/c/c.html", tool: "create_whiteboard_artifact" },
      { path: "artifacts/a/notes.md", tool: "workspace_create" }
    ];

    const onChecked = vi.fn();
    await runChatHtmlRenderCheck({
      runKey,
      workspaceRoot: root,
      writes,
      report,
      inspect,
      onChecked
    });
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining("[RENDER CHECK] artifacts/a/a.html")
    );
    expect(onChecked).toHaveBeenCalledWith("artifacts/a/a.html", "findings", 1);

    // Same version again: no second render.
    await runChatHtmlRenderCheck({ runKey, workspaceRoot: root, writes, report, inspect });
    expect(inspect).toHaveBeenCalledTimes(1);

    // The partial page completes: it is checked now.
    page(root, "artifacts/b/b.html", "<html><body>all</body></html>");
    await runChatHtmlRenderCheck({ runKey, workspaceRoot: root, writes, report, inspect });
    expect(inspect).toHaveBeenCalledTimes(2);
  });

  it("stays silent for clean pages and when Chromium is unavailable", async () => {
    const root = makeTempDirSync("mokun-render-check-");
    page(root, "artifacts/a/a.html", "<html></html>");
    const report = vi.fn();
    const outcomes: string[] = [];
    const writes = [{ path: "artifacts/a/a.html", tool: "create_artifact" }];
    await runChatHtmlRenderCheck({
      runKey: {},
      workspaceRoot: root,
      writes,
      report,
      inspect: async () => clean
    });
    await runChatHtmlRenderCheck({
      runKey: {},
      workspaceRoot: root,
      writes,
      report,
      inspect: async () => null,
      onChecked: (subject, outcome) => outcomes.push(`${subject}:${outcome}`)
    });
    expect(report).not.toHaveBeenCalled();
    expect(outcomes).toEqual(["artifacts/a/a.html:unavailable"]);
  });

  it("keeps naming unbalanced tags that a browser repairs silently", async () => {
    const root = makeTempDirSync("mokun-render-check-");
    const writes = [{ path: "artifacts/a/a.html", tool: "workspace_replace" }];
    const report = vi.fn();
    const outcomes: string[] = [];
    page(root, "artifacts/a/a.html", "<!doctype html><html><body><div><span>x</div></body></html>");
    await runChatHtmlRenderCheck({
      runKey: {},
      workspaceRoot: root,
      writes,
      report,
      inspect: async () => clean,
      onChecked: (subject, outcome, findings) => outcomes.push(`${outcome}:${findings > 0}`)
    });
    expect(report).toHaveBeenCalledTimes(1);
    expect(String(report.mock.calls[0]?.[0])).toContain("unbalanced tags");
    expect(outcomes).toEqual(["findings:true"]);
  });

  it("names errors, overflow widths and empty sections, capped", () => {
    const text = formatRenderCheckFindings("artifacts/x.html", {
      ...clean,
      errors: ["e1", "e2", "e3", "e4"],
      overflowWidths: [390],
      emptyPanels: ["kpis"],
      blankWidths: [390]
    });
    expect(text).toContain("e1 | e2 | e3 (+1 more)");
    expect(text).toContain("390 px");
    expect(text).toContain("empty sections: kpis");
    expect(text).toContain("the first screen shows nothing at 390 px");
    expect(text).toContain("does not block");
    expect(formatRenderCheckFindings("x.html", clean)).toBe("");
  });

  it("names the elements that make the page wider than the screen", () => {
    const message = formatRenderCheckFindings("artifacts/gk/gk.html", {
      ...clean,
      overflowWidths: [390],
      overflowCulprits: ["ul.nav-links to 520 px"]
    });
    expect(message).toContain(
      "horizontal scrolling at 390 px width (past the right edge: ul.nav-links to 520 px)"
    );
  });

  it("tells the model why a request is blocked and what failed to load", () => {
    const text = formatRenderCheckFindings("artifacts/x.html", {
      ...clean,
      failedLoads: ["https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js (HTTP 404)"],
      blockedRequests: ["images.example.org (image)", "api.example.org (fetch)"],
      lowContrast: ["p.lede 2.3:1 (needs 4.5:1)"]
    });
    expect(text).toContain("did not load: https://cdn.jsdelivr.net/npm/gsap@3.12.5");
    expect(text).toContain(
      "blocked by the viewer policy: images.example.org (image), api.example.org (fetch)"
    );
    expect(text).toContain("cdn.jsdelivr.net");
    expect(text).toContain("text below WCAG AA contrast: p.lede 2.3:1 (needs 4.5:1)");
  });

  it("names a missing sibling file by its path, never as a policy block", () => {
    const text = formatRenderCheckFindings("artifacts/clip.html", {
      ...clean,
      missingFiles: ["vendor/clip/lib/util.js (script)", "img/hero.png (image)"],
      errors: ["CLIP is not defined"]
    });
    expect(text).toContain(
      "missing beside the page: vendor/clip/lib/util.js (script), img/hero.png (image) — copy the file there or fix the path"
    );
    expect(text).not.toContain("viewer policy");
    expect(text).not.toContain("mokun.invalid");
    const many = formatRenderCheckFindings("artifacts/clip.html", {
      ...clean,
      missingFiles: ["a.js (script)", "b.js (script)", "c.js (script)", "d.js (script)"]
    });
    expect(many).toContain("a.js (script), b.js (script), c.js (script) (+1 more)");
  });

  it("keeps phone overflow for page types and drops it where the canvas is the design's own", () => {
    const found: RenderedPageInspection = {
      ...clean,
      overflowWidths: [390],
      emptyPanels: ["later"],
      lowContrast: ["h2 2.0:1 (needs 3:1)"]
    };
    for (const type of ["website", "document", "resume", "html_email", "research"] as const) {
      expect(designRenderFindings(found, type).overflowWidths).toEqual([390]);
    }
    for (const type of [
      "app_mockup",
      "deck",
      "animation",
      "object_3d",
      "wireframe",
      "blank",
      "auto"
    ] as const) {
      expect(designRenderFindings(found, type).overflowWidths).toEqual([]);
    }
    expect(designRenderFindings(found, "website").emptyPanels).toEqual([]);
    expect(designRenderFindings(found, "website").lowContrast).toHaveLength(1);
    expect(designRenderFindings(found, "object_3d").lowContrast).toEqual([]);
  });

  it("holds a design page to overflow and contrast, and a plain chat page to neither contrast nor design rules", async () => {
    const project = makeTempDirSync("mokun-render-check-");
    const root = path.join(project, "chats", "35d76c35-ca04-4e06-b60e-e89c676d9476");
    writeFileSync(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ design: { outputType: "website" } })
    );
    page(root, "artifacts/a/a.html", "<html></html>");
    const report = vi.fn();
    const inspect = vi.fn(
      async (): Promise<RenderedPageInspection> => ({
        ...clean,
        overflowWidths: [390],
        emptyPanels: ["later"],
        lowContrast: ["p.lede 2.3:1 (needs 4.5:1)"]
      })
    );
    await runChatHtmlRenderCheck({
      runKey: {},
      workspaceRoot: root,
      writes: [{ path: "artifacts/a/a.html", tool: "create_artifact" }],
      report,
      inspect
    });
    const message = String(report.mock.calls[0]?.[0]);
    expect(message).toContain("horizontal scrolling at 390 px");
    expect(message).toContain("text below WCAG AA contrast");
    expect(message).not.toContain("empty sections");

    const plain = makeTempDirSync("mokun-render-check-");
    page(plain, "artifacts/a/a.html", "<html></html>");
    const plainReport = vi.fn();
    await runChatHtmlRenderCheck({
      runKey: {},
      workspaceRoot: plain,
      writes: [{ path: "artifacts/a/a.html", tool: "create_artifact" }],
      report: plainReport,
      inspect
    });
    const plainMessage = String(plainReport.mock.calls[0]?.[0]);
    expect(plainMessage).toContain("empty sections: later");
    expect(plainMessage).not.toContain("WCAG");
  });
  it("samples the film of a motion design page and puts its findings on the report line", async () => {
    const project = makeTempDirSync("mokun-render-check-");
    const root = path.join(project, "chats", "35d76c35-ca04-4e06-b60e-e89c676d9476");
    writeFileSync(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ design: { outputType: "animation" } })
    );
    page(root, "artifacts/film/index.html", "<html><body>film</body></html>");
    const checkMotion = vi.fn(async () => ({
      findings: [
        { code: "blank_first_frame" as const, at: 0, line: "the first frame is empty" },
        { code: "random_source" as const, line: "Math.random() differs on every play" }
      ]
    }));
    const report = vi.fn();
    await runChatHtmlRenderCheck({
      runKey: {},
      workspaceRoot: root,
      writes: [{ path: "artifacts/film/index.html", tool: "create_artifact" }],
      report,
      inspect: async () => clean,
      checkMotion
    });
    expect(checkMotion).toHaveBeenCalledTimes(1);
    const message = String(report.mock.calls[0]?.[0]);
    expect(message).toContain(
      "film: blank_first_frame at 0 s: the first frame is empty; random_source: Math.random() differs on every play"
    );

    const website = makeTempDirSync("mokun-render-check-");
    const siteRoot = path.join(website, "chats", "35d76c35-ca04-4e06-b60e-e89c676d9476");
    writeFileSync(
      path.join(website, ".mokun-chat-project.json"),
      JSON.stringify({ design: { outputType: "website" } })
    );
    page(siteRoot, "artifacts/site/index.html", "<html></html>");
    checkMotion.mockClear();
    await runChatHtmlRenderCheck({
      runKey: {},
      workspaceRoot: siteRoot,
      writes: [{ path: "artifacts/site/index.html", tool: "create_artifact" }],
      report: vi.fn(),
      inspect: async () => clean,
      checkMotion
    });
    expect(checkMotion).not.toHaveBeenCalled();
  });

  it("holds a page that declares its medium to the same contrast and rules outside a Design project", async () => {
    const found: RenderedPageInspection = {
      ...clean,
      overflowWidths: [390],
      emptyPanels: ["later"],
      lowContrast: ["p.lede 2.3:1 (needs 4.5:1)"]
    };
    const check = async (root: string, html: string, manifest?: object): Promise<string> => {
      page(root, "artifacts/a/a.html", html);
      if (manifest) page(root, "artifacts/a/.mokun/a.html.artifact.json", JSON.stringify(manifest));
      const report = vi.fn();
      await runChatHtmlRenderCheck({
        runKey: {},
        workspaceRoot: root,
        writes: [{ path: "artifacts/a/a.html", tool: "create_artifact" }],
        report,
        inspect: async () => found
      });
      return String(report.mock.calls[0]?.[0]);
    };

    const marked = await check(
      makeTempDirSync("mokun-render-check-"),
      '<!doctype html><html data-mokun-medium="website"><body></body></html>'
    );
    expect(marked).toContain("horizontal scrolling at 390 px");
    expect(marked).toContain("text below WCAG AA contrast");
    expect(marked).not.toContain("empty sections");

    const recorded = await check(
      makeTempDirSync("mokun-render-check-"),
      "<html><body></body></html>",
      { medium: "website" }
    );
    expect(recorded).toContain("text below WCAG AA contrast");

    const deck = await check(
      makeTempDirSync("mokun-render-check-"),
      '<html data-mokun-medium="deck"><body></body></html>'
    );
    expect(deck).toContain("text below WCAG AA contrast");
    expect(deck).not.toContain("horizontal scrolling");

    const unmarked = await check(
      makeTempDirSync("mokun-render-check-"),
      "<html><body></body></html>"
    );
    expect(unmarked).toContain("empty sections: later");
    expect(unmarked).not.toContain("WCAG");
  });

  it("samples the film of an animation page that declares its medium in a plain chat", async () => {
    const root = makeTempDirSync("mokun-render-check-");
    page(
      root,
      "artifacts/film/index.html",
      '<html data-mokun-medium="animation"><body></body></html>'
    );
    const checkMotion = vi.fn(async () => ({ findings: [] }));
    await runChatHtmlRenderCheck({
      runKey: {},
      workspaceRoot: root,
      writes: [{ path: "artifacts/film/index.html", tool: "create_artifact" }],
      report: vi.fn(),
      inspect: async () => clean,
      checkMotion
    });
    expect(checkMotion).toHaveBeenCalledTimes(1);
  });

  it("asks for the medium the chat opened when the page names none", async () => {
    const root = makeTempDirSync("mokun-render-check-");
    page(
      root,
      "artifacts/gk/gk.html",
      '<!doctype html><html lang="de"><body>Gießkanne</body></html>'
    );
    const entry = (medium: string) => ({
      toolName: "get_artifact_craft",
      args: JSON.stringify({ medium }),
      content: JSON.stringify({ success: true, medium, skill_id: `design-${medium}` })
    });
    const doctrine = {
      toolName: "get_artifact_craft",
      args: '{"medium":"deck"}',
      content: '{"success":true,"family":"deck","doctrine":"…"}'
    };
    const report = vi.fn();
    await runWithObservedToolResults(
      () => [entry("website"), doctrine],
      async () => {
        expect(openedDesignMedium()).toBe("website");
        await runChatHtmlRenderCheck({
          runKey: {},
          workspaceRoot: root,
          writes: [{ path: "artifacts/gk/gk.html", tool: "workspace_create" }],
          report,
          inspect: async () => clean
        });
      }
    );
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0]![0]).toContain('<html lang="…" data-mokun-medium="website">');
    expect(
      runWithObservedToolResults(() => [entry("website"), entry("deck")], openedDesignMedium)
    ).toBeNull();
    expect(openedDesignMedium()).toBeNull();
  });
});
