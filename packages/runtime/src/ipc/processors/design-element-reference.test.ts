import fs, { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleDesignRequestAction } from "./design-request-processor.js";

const fixture = JSON.parse(
  readFileSync(
    new URL("../../../../../contracts/design-preview-agent.json", import.meta.url),
    "utf8"
  )
) as { agentToHost: Array<{ type: string; purpose?: string; element?: unknown }> };
const picked = fixture.agentToHost.find((msg) => msg.type === "picked" && msg.purpose === "edit")!;

function setup() {
  const root = makeTempDirSync("mokun-design-reference-");
  const page = path.join(chatSessionRoot(root, "sess-1"), "artifacts", "landing", "index.html");
  mkdirSync(path.dirname(page), { recursive: true });
  writeFileSync(page, "<html><head><title>Landing</title></head><body></body></html>");
  const references: Array<{ label: string; markdown: string; reference: unknown }> = [];
  const deps = {
    store: { getState: () => ({ sessionId: "sess-1" }) },
    resolveChatProjectRoots: () => [root],
    attachments: {
      admitReference: vi.fn(
        async (input: { label: string; markdown: string; reference: unknown }) => {
          references.push(input);
          return { id: "ref-1", label: input.label, kind: "reference" };
        }
      )
    }
  } as unknown as IpcServerDeps;
  return { deps, references, page };
}

describe("admitDesignElementReference", () => {
  it("admits the agent's pick as a reference to the chat's design page, no pane involved", async () => {
    const { deps, references, page } = setup();
    const result = await handleDesignRequestAction({ deps }, "admitDesignElementReference", {
      ref: "artifacts/landing/index.html",
      element: picked.element,
      // A forged selector never reaches the reference, and an element that shows text is named by it.
      selector: "body",
      label: "forged"
    });
    expect(result).toMatchObject({
      handled: true,
      result: { success: true, id: "ref-1", filename: "Start free trial" }
    });
    const [admitted] = references;
    expect(admitted!.label).toBe("Start free trial");
    expect(admitted!.markdown).toMatch(/^# Element the user picked in the Design preview/);
    expect(admitted!.markdown).not.toContain("browser pane");
    expect(admitted!.markdown).toContain("- Page: Landing — `artifacts/landing/index.html`");
    expect(admitted!.markdown).toContain("accessible name `Start free trial`");
    expect(admitted!.reference).toMatchObject({
      kind: "browser_element",
      title: "Landing",
      tag: "button",
      selector: "#cta",
      role: "button",
      name: "Start free trial"
    });
    expect((admitted!.reference as { url: string }).url).toBe(new URL(`file://${page}`).href);
  });

  it("names an element that shows no text by the client's word, never by a path in it", async () => {
    const { deps, references } = setup();
    const element = {
      ...(picked.element as Record<string, unknown>),
      name: undefined,
      text: "",
      attributes: {}
    };
    await handleDesignRequestAction({ deps }, "admitDesignElementReference", {
      ref: "artifacts/landing/index.html",
      element,
      label: "Bild/../x"
    });
    await handleDesignRequestAction({ deps }, "admitDesignElementReference", {
      ref: "artifacts/landing/index.html",
      element
    });
    expect(references.map((entry) => entry.label)).toEqual(["Bild .. x", "button#cta"]);
  });

  it("admits a Canvas pick on a working-folder page named by its path", async () => {
    const { deps, references } = setup();
    const folder = makeTempDirSync("mokun-canvas-folder-");
    const site = path.join(folder, "site", "index.html");
    mkdirSync(path.dirname(site), { recursive: true });
    writeFileSync(site, "<html><head><title>Site</title></head><body></body></html>");
    const withFolder = {
      ...deps,
      workspaceRoot: makeTempDirSync("mokun-canvas-ws-"),
      getPreviewRoots: () => [folder]
    } as unknown as IpcServerDeps;
    const result = await handleDesignRequestAction(
      { deps: withFolder },
      "admitDesignElementReference",
      { ref: `@fs${site.split(path.sep).join("/")}`, element: picked.element, surface: "canvas" }
    );
    expect(result).toMatchObject({ result: { success: true } });
    const [admitted] = references;
    expect(admitted!.markdown).toMatch(/^# Element the user picked in the Canvas/);
    expect(admitted!.markdown).toContain(site.split(path.sep).join("/"));

    const outside = makeTempDirSync("mokun-canvas-outside-");
    const other = path.join(outside, "x.html");
    writeFileSync(other, "<html></html>");
    expect(
      await handleDesignRequestAction({ deps: withFolder }, "admitDesignElementReference", {
        ref: `@fs${other.split(path.sep).join("/")}`,
        element: picked.element,
        surface: "canvas"
      })
    ).toMatchObject({ result: { success: false } });
  });

  it("admits a pick in a code session, naming the page by its repo-relative path", async () => {
    const { deps, references } = setup();
    const repo = fs.realpathSync(makeTempDirSync("mokun-code-reference-"));
    const worktree = fs.realpathSync(makeTempDirSync("mokun-code-reference-wt-"));
    const mockup = ".mokun/mockups/home/index.html";
    for (const root of [repo, worktree]) {
      mkdirSync(path.dirname(path.join(root, mockup)), { recursive: true });
      writeFileSync(
        path.join(root, mockup),
        "<html><head><title>Home mockup</title></head><body></body></html>"
      );
    }
    writeFileSync(path.join(repo, ".env"), "KEY=1");
    writeFileSync(path.join(repo, "notes.html"), "<html></html>");
    const codeDeps = {
      store: deps.store,
      attachments: deps.attachments,
      workspaceRoot: repo,
      agentController: { workspaceRoot: worktree },
      getPreviewRoots: () => [repo, worktree]
    } as unknown as IpcServerDeps;
    const pick = (abs: string) =>
      handleDesignRequestAction({ deps: codeDeps }, "admitDesignElementReference", {
        ref: `@fs${abs.split(path.sep).join("/")}`,
        element: picked.element,
        surface: "canvas"
      });

    // The session's tools run in the worktree: the page is named relative to it.
    expect(await pick(path.join(worktree, mockup))).toMatchObject({ result: { success: true } });
    const [admitted] = references;
    expect(admitted!.markdown).toMatch(/^# Element the user picked in the design viewer/);
    expect(admitted!.markdown).toContain(`- Page: Home mockup — \`${mockup}\``);
    expect(admitted!.reference).toMatchObject({ kind: "browser_element", title: "Home mockup" });

    // A page of the project root outside the worktree is named from that root.
    expect(await pick(path.join(repo, "notes.html"))).toMatchObject({ result: { success: true } });
    expect(references[1]!.markdown).toContain("`notes.html`");

    // The route's hidden-path rule gates the pick too.
    expect(await pick(path.join(repo, ".env"))).toMatchObject({ result: { success: false } });
    expect(references).toHaveLength(2);
  });

  it("refuses what is not an element of an HTML chat page", async () => {
    const { deps, references } = setup();
    const call = (params: unknown) =>
      handleDesignRequestAction({ deps }, "admitDesignElementReference", params);
    expect(await call({ ref: "artifacts/x.png", element: picked.element })).toMatchObject({
      result: { success: false }
    });
    expect(await call({ ref: "artifacts/landing/index.html", element: { tag: 3 } })).toMatchObject({
      result: { success: false }
    });
    expect(await call({ ref: ".mokun/x.html", element: picked.element })).toMatchObject({
      result: { success: false }
    });
    expect(references).toEqual([]);
  });

  describe("view state and selection", () => {
    function pageWithCards(): ReturnType<typeof setup> & { cards: unknown[] } {
      const ctx = setup();
      writeFileSync(
        ctx.page,
        [
          "<html><head><title>Lumen</title></head><body>",
          '<section id="plans">',
          '<div class="card"><h3>Free</h3><p>0 per month</p></div>',
          '<div class="card pro"><h3>Pro</h3><p>9 per month</p></div>',
          '<div class="card"><h3>Team</h3><p>29 per month</p></div>',
          "</section></body></html>"
        ].join("\n")
      );
      const card = (nth: number, name: string, html: string) => ({
        tag: "div",
        classes: ["card"],
        attributes: {},
        text: name,
        textTruncated: false,
        // The live DOM's markup differs from the file (an injected attribute).
        html: html.replace("<div", '<div data-live="1"'),
        htmlTruncated: false,
        rect: { x: 10 * nth, y: 40, width: 220, height: 160 },
        viewport: { width: 1280, height: 800 },
        shadow: false,
        path: [
          { tag: "div", nthOfType: nth, ofType: 3 },
          { tag: "section", id: "plans", idUnique: true, nthOfType: 1, ofType: 1 }
        ],
        computedStyles: { "background-color": "rgb(255, 255, 255)", "border-radius": "12px" }
      });
      return {
        ...ctx,
        cards: [
          card(1, "Free", '<div class="card"><h3>Free</h3><p>0 per month</p></div>'),
          card(2, "Pro", '<div class="card pro"><h3>Pro</h3><p>9 per month</p></div>'),
          card(3, "Team", '<div class="card"><h3>Team</h3><p>29 per month</p></div>')
        ]
      };
    }
    const call = (deps: IpcServerDeps, params: unknown) =>
      handleDesignRequestAction({ deps }, "admitDesignElementReference", params);

    it("names the shown view on the page line, and says nothing for what is missing", async () => {
      const { deps, references } = setup();
      const ref = "artifacts/landing/index.html";
      await call(deps, {
        ref,
        element: picked.element,
        view: {
          slide: { index: 3, total: 9, title: "Pricing" },
          device: { name: "iPhone 15", width: 393, height: 852 },
          version: "run-17"
        }
      });
      expect(references[0]!.markdown).toContain(
        "- Page: Landing — `artifacts/landing/index.html` (absolute: "
      );
      expect(references[0]!.markdown).toContain(
        "— slide 4 of 9 “Pricing” — iPhone 15 (393×852) — version of run run-17\n"
      );

      await call(deps, { ref, element: picked.element, view: { device: { name: "Pixel 8" } } });
      expect(references[1]!.markdown).toMatch(/^- Page: .*\) — Pixel 8$/m);

      await call(deps, { ref, element: picked.element, view: { slide: { index: -2 }, junk: 1 } });
      await call(deps, { ref, element: picked.element });
      for (const index of [2, 3]) {
        expect(references[index]!.markdown).toMatch(/^- Page: [^\n]*\)$/m);
      }
    });

    it("lists a multi-selection as one reference with the markup of the page file", async () => {
      const { deps, references, cards } = pageWithCards();
      const result = await call(deps, {
        ref: "artifacts/landing/index.html",
        elements: cards,
        view: { motion: { time: 1.234, scene: "intro" } }
      });
      expect(result).toMatchObject({ result: { success: true } });
      expect(references).toHaveLength(1);
      const { label, markdown } = references[0]!;
      expect(label).toBe("Free +2");
      expect(markdown).toMatch(/^# Elements the user picked in the Design preview/);
      expect(markdown).toContain("film at 1.23 s, scene intro");
      expect(markdown).toContain("- Selection: 3 elements");
      expect(markdown).toMatch(/## 1\. div · Free[\s\S]*## 2\. div · Pro[\s\S]*## 3\. div · Team/);
      expect(markdown).toContain("#plans > div:nth-of-type(2)");
      // The patch has to match the file: the live DOM's injected attribute never appears.
      expect(markdown).toContain('<div class="card pro"><h3>Pro</h3><p>9 per month</p></div>');
      expect(markdown).not.toContain("data-live");
      expect(markdown).toContain("HTML in the page file:");
      expect(markdown).toContain(
        "- Computed styles: `background-color: rgb(255, 255, 255); border-radius: 12px`"
      );
    });

    it("budgets a large selection against the window and caps the listed elements", async () => {
      const { deps, references, cards } = pageWithCards();
      const first = cards[0] as { text: string; html: string };
      const many = Array.from({ length: 15 }, () => ({
        ...first,
        text: "word ".repeat(400),
        html: `<div>${"x".repeat(5000)}</div>`
      }));
      const small = {
        ...deps,
        store: { getState: () => ({ sessionId: "sess-1", maxContextTokens: 8192 }) }
      } as unknown as IpcServerDeps;
      await call(small, { ref: "artifacts/landing/index.html", elements: many });
      const { markdown } = references[0]!;
      expect(markdown).toContain("- Selection: 15 elements (3 not listed)");
      expect(markdown.match(/^## \d+\./gm)).toHaveLength(12);
      expect(markdown).toContain("(excerpt)");
      expect(markdown.length).toBeLessThan(14_000);
      // A forged element anywhere in the list refuses the whole pick.
      references.length = 0;
      expect(
        await call(deps, { ref: "artifacts/landing/index.html", elements: [first, { tag: 3 }] })
      ).toMatchObject({ result: { success: false } });
      expect(references).toEqual([]);
    });

    it("tells the model to patch only the selection, with the tools of that surface", async () => {
      const { deps, references, cards } = pageWithCards();
      await call(deps, { ref: "artifacts/landing/index.html", element: cards[1] });
      await call(deps, {
        ref: "artifacts/landing/index.html",
        element: cards[1],
        surface: "canvas"
      });
      for (const { markdown } of references) {
        expect(markdown).toContain("Scope of an edit:");
        expect(markdown).toContain("`artifact` (action=patch) or `workspace_replace`");
        expect(markdown).toContain("only the selected element and what is inside it");
        expect(markdown).toContain("byte-identical");
      }
      await call(deps, { ref: "artifacts/landing/index.html", elements: cards });
      expect(references[2]!.markdown).toContain("the selected elements and what is inside them");
    });
  });
});
