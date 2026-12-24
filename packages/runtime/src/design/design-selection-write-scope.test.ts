import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { StoreAttachmentReference } from "../agent/store/agent-store-types.js";
import {
  designSelectionsOf,
  runSelectionWriteScopeCheck,
  selectionWriteScope
} from "./design-selection-write-scope.js";

const PAGE = [
  "<!doctype html>",
  "<html>",
  "<head><title>Shop</title><style>.card{padding:8px}</style></head>",
  "<body>",
  '<header id="top"><h1>Lumen</h1></header>',
  "<main>",
  '<section class="card"><h2>Starter</h2><p>Ten seats</p></section>',
  '<section class="card"><h2>Team</h2><p>Fifty seats</p></section>',
  "</main>",
  "<footer><p>Contact</p></footer>",
  "</body>",
  "</html>"
].join("\n");

const FIRST_CARD = "body > main > section:nth-of-type(1)";
const SECOND_CARD = "body > main > section:nth-of-type(2)";

describe("selectionWriteScope", () => {
  it("is inside when only the selected element changed", () => {
    const after = PAGE.replace("<h2>Starter</h2>", '<h2 style="font-weight:800">Starter</h2>');
    expect(selectionWriteScope(PAGE, after, [FIRST_CARD])).toEqual({ kind: "inside" });
  });

  it("is inside when every selected element changed and nothing else", () => {
    const after = PAGE.replaceAll("<h2>", '<h2 class="big">');
    expect(selectionWriteScope(PAGE, after, [FIRST_CARD, SECOND_CARD])).toEqual({
      kind: "inside"
    });
  });

  it("names the element outside the selection that changed", () => {
    const after = PAGE.replace("<p>Contact</p>", "<p>Write to us</p>");
    const scope = selectionWriteScope(PAGE, after, [FIRST_CARD]);
    expect(scope.kind).toBe("outside");
    if (scope.kind !== "outside") return;
    expect(scope.changes.map((change) => change.where)).toEqual(["body > footer > p"]);
  });

  it("reports a rule added to the stylesheet next to an inside change", () => {
    const after = PAGE.replace("</style>", ".card{margin:24px}</style>").replace(
      "<h2>Starter</h2>",
      "<h2>Starter plan</h2>"
    );
    const scope = selectionWriteScope(PAGE, after, [FIRST_CARD]);
    expect(scope.kind).toBe("outside");
    if (scope.kind !== "outside") return;
    expect(scope.changes).toHaveLength(1);
    expect(scope.changes[0]!.where).toBe("html > head > style");
  });

  it("reports the second card when only the first was selected", () => {
    const after = PAGE.replaceAll("<h2>", "<h2 class='x'>");
    const scope = selectionWriteScope(PAGE, after, [FIRST_CARD]);
    expect(scope.kind).toBe("outside");
    if (scope.kind !== "outside") return;
    expect(scope.changes.map((change) => change.where)).toEqual([
      "body > main > section:nth-of-type(2) > h2"
    ]);
  });

  it("treats a whole-page rewrite as a change outside the selection", () => {
    const rewritten = `<!doctype html><html><body><main><section class="hero"><h1>Lumen</h1></section></main></body></html>`;
    const scope = selectionWriteScope(PAGE, rewritten, [FIRST_CARD]);
    expect(scope.kind).toBe("outside");
    if (scope.kind !== "outside") return;
    expect(scope.changedChars / scope.outsideChars).toBeGreaterThan(0.5);
  });

  it("counts an insertion on the edge of the selection as inside", () => {
    const after = PAGE.replace(
      '<section class="card"><h2>Starter',
      '<div class="frame"><section class="card"><h2>Starter'
    ).replace("Ten seats</p></section>", "Ten seats</p></section></div>");
    expect(selectionWriteScope(PAGE, after, [FIRST_CARD])).toEqual({ kind: "inside" });
  });

  it("is unlocated when a selector names no element of the earlier page", () => {
    expect(selectionWriteScope(PAGE, PAGE, ["body > aside"])).toEqual({ kind: "unlocated" });
  });
});

describe("designSelectionsOf", () => {
  const reference = (extra: Partial<StoreAttachmentReference>): StoreAttachmentReference => ({
    kind: "browser_element",
    url: pathToFileURL("/work/chat/artifacts/shop/index.html").href,
    tag: "section",
    selector: FIRST_CARD,
    ...extra
  });

  it("keeps a page file's whole selection", () => {
    expect(
      designSelectionsOf([reference({ selectors: [FIRST_CARD, SECOND_CARD] }), undefined])
    ).toEqual([
      { pageAbs: "/work/chat/artifacts/shop/index.html", selectors: [FIRST_CARD, SECOND_CARD] }
    ]);
  });

  it("joins several references to one page into one selection", () => {
    expect(
      designSelectionsOf([
        reference({ selectors: [FIRST_CARD] }),
        reference({ selector: SECOND_CARD, selectors: [SECOND_CARD] }),
        reference({ selectors: [FIRST_CARD] })
      ])
    ).toEqual([
      { pageAbs: "/work/chat/artifacts/shop/index.html", selectors: [FIRST_CARD, SECOND_CARD] }
    ]);
  });

  it("ignores references that name no selection of a page file", () => {
    expect(
      designSelectionsOf([
        reference({}),
        reference({ url: "https://example.test/", selectors: [FIRST_CARD] })
      ])
    ).toEqual([]);
  });
});

describe("runSelectionWriteScopeCheck", () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function setup(current: string) {
    const root = makeTempDirSync("selection-scope-");
    roots.push(root);
    const abs = path.join(root, "artifacts", "shop", "index.html");
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, current);
    return { root, abs };
  }

  function run(
    root: string,
    abs: string,
    options: { preImage?: string | null; runKey?: object; selectors?: string[] }
  ) {
    const reports: string[] = [];
    const checks: Array<[string, string, number]> = [];
    runSelectionWriteScopeCheck({
      workspaceRoot: root,
      writes: [{ path: "artifacts/shop/index.html" }],
      selections: [{ pageAbs: abs, selectors: options.selectors ?? [FIRST_CARD] }],
      readPreImage: () => (options.preImage === undefined ? PAGE : options.preImage),
      runKey: options.runKey ?? {},
      report: (message) => reports.push(message),
      onChecked: (subject, outcome, findings) => checks.push([subject, outcome, findings])
    });
    return { reports, checks };
  }

  it("is clean and silent for a write inside the selection", () => {
    const { root, abs } = setup(PAGE.replace("<h2>Starter</h2>", "<h2>Starter plan</h2>"));
    const { reports, checks } = run(root, abs, {});
    expect(reports).toEqual([]);
    expect(checks).toEqual([["artifacts/shop/index.html", "clean", 0]]);
  });

  it("reports a write outside the selection once per run and traces it", () => {
    const { root, abs } = setup(PAGE.replace("<p>Contact</p>", "<p>Write to us</p>"));
    const runKey = {};
    const first = run(root, abs, { runKey });
    const second = run(root, abs, { runKey });
    expect(first.checks).toEqual([["artifacts/shop/index.html", "findings", 1]]);
    expect(first.reports).toHaveLength(1);
    expect(first.reports[0]).toContain("[PAGE CHECK]");
    expect(first.reports[0]).toContain(FIRST_CARD);
    expect(first.reports[0]).toContain("body > footer > p");
    expect(first.reports[0]).toContain("does not block anything");
    expect(second.reports).toEqual([]);
    expect(second.checks).toEqual([]);
  });

  it("traces unavailable when no pre-image was kept", () => {
    const { root, abs } = setup(PAGE);
    expect(run(root, abs, { preImage: null }).checks).toEqual([
      ["artifacts/shop/index.html", "unavailable", 0]
    ]);
  });

  it("leaves a page without a selection alone", () => {
    const { root } = setup(PAGE);
    const reports: string[] = [];
    runSelectionWriteScopeCheck({
      workspaceRoot: root,
      writes: [{ path: "artifacts/shop/index.html" }, { path: "notes.md" }],
      selections: [{ pageAbs: path.join(root, "other.html"), selectors: [FIRST_CARD] }],
      readPreImage: () => PAGE,
      runKey: {},
      report: (message) => reports.push(message),
      onChecked: () => reports.push("checked")
    });
    expect(reports).toEqual([]);
  });
});
