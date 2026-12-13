import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildBehavioralRecipe,
  pickBehavioralRecipeFromSnippet,
  sniffBehavioralVerifyRecipe
} from "./behavioral-verify-recipes.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("sniffBehavioralVerifyRecipe", () => {
  it("targets a changed non-index HTML file as thin DOM interactive when a button exists", async () => {
    const root = await makeTempDir("mokun-behavioral-");
    await writeFile(
      path.join(root, "garden.html"),
      `<!doctype html><html><body>
        <canvas></canvas>
        <button>Plant</button>
        <script>requestAnimationFrame(()=>{});</script>
      </body></html>`,
      "utf8"
    );

    try {
      const recipe = await sniffBehavioralVerifyRecipe({
        workspaceRoot: root,
        changedFiles: ["garden.html"]
      });

      expect(recipe?.htmlPath).toBe("garden.html");
      expect(recipe?.id).toBe("dom_interactive");
      expect(recipe?.evaluate.map((c) => c.label)).toContain("visible text");
      expect(recipe?.clicks.length).toBeGreaterThan(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("does not treat canvas / rAF / player wiring as a special genre recipe", () => {
    expect(
      pickBehavioralRecipeFromSnippet(`
        <canvas></canvas><button>Start</button><script>
        let gameState = { state: 'menu' };
        let player = { x: 10, y: 0, vy: 0 };
        addEventListener('keydown', () => {});
        requestAnimationFrame(() => {});
        </script>
      `)
    ).toBe("dom_interactive");

    const recipe = buildBehavioralRecipe("dom_interactive", { includePrimaryClick: true });
    expect(recipe.clicks.map((c) => c.description)).toContain("primary interactive control");
    expect(recipe.evaluate.map((c) => c.label)).not.toContain("canvas has drawn content");
    expect(recipe.evaluate.map((c) => c.label)).not.toContain("numeric state progresses over time");
    expect(recipe.postClickEvaluate?.map((c) => c.label)).toContain(
      "page still rendered after interaction"
    );
  });

  it("classifies canvas-only pages without controls as static_page", () => {
    expect(
      pickBehavioralRecipeFromSnippet(
        "<canvas></canvas><script>requestAnimationFrame(()=>{});</script>"
      )
    ).toBe("static_page");
  });

  it("does not treat requestAnimationFrame UI animations as a special recipe", () => {
    expect(
      pickBehavioralRecipeFromSnippet(`
        <h1 class="scramble-text">DOOMSCROLL</h1>
        <a class="btn">Get Juice</a>
        <script>
        function animate() { requestAnimationFrame(animate); }
        requestAnimationFrame(animate);
        </script>
      `)
    ).toBe("dom_interactive");
  });

  it("picks form and spa shells from structural HTML cues", () => {
    expect(
      pickBehavioralRecipeFromSnippet(
        '<form><input name="q"><button type="submit">Go</button></form>'
      )
    ).toBe("form_interactive");
    expect(
      pickBehavioralRecipeFromSnippet('<div id="root"></div><script>createRoot(el)</script>')
    ).toBe("spa_shell");
    expect(pickBehavioralRecipeFromSnippet("<p>hello</p><script>console.log(1)</script>")).toBe(
      "static_page"
    );
  });

  it("sniffs linked scripts only for HTML structure, not game globals", async () => {
    const root = await makeTempDir("mokun-behavioral-pc-");
    try {
      await writeFile(
        path.join(root, "index.html"),
        `<!doctype html><html><body><canvas></canvas><button id="start">Start</button>
         <script src="main.js"></script></body></html>`,
        "utf8"
      );
      await writeFile(
        path.join(root, "main.js"),
        `
        const GameState = { state: 'menu' };
        const Player = { x: 1, y: 2, vy: 0 };
        addEventListener('keydown', () => {});
        requestAnimationFrame(() => {});
        `,
        "utf8"
      );
      const recipe = await sniffBehavioralVerifyRecipe({
        workspaceRoot: root,
        changedFiles: ["index.html", "main.js"]
      });
      expect(recipe?.id).toBe("dom_interactive");
      expect(recipe?.clicks.length).toBeGreaterThan(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("static_page recipe asserts", () => {
  interface FakeEl {
    tagName: string;
    innerText: string;
    children: FakeEl[];
    shadowRoot?: undefined;
  }
  const el = (tagName: string, innerText = "", children: FakeEl[] = []): FakeEl => ({
    tagName,
    innerText,
    children
  });

  function runAsserts(bodyChildren: FakeEl[]): boolean[] {
    const all = (nodes: FakeEl[]): FakeEl[] => nodes.flatMap((n) => [n, ...all(n.children)]);
    const body = {
      ...el("BODY", "", bodyChildren),
      isConnected: true,
      querySelectorAll: () => all(bodyChildren)
    };
    const document = { body, querySelector: () => null };
    return buildBehavioralRecipe("static_page").evaluate.map((e) =>
      Boolean(new Function("document", `return (${e.expression});`)(document))
    );
  }

  it("holds on a page that declares no scripts", () => {
    expect(runAsserts([el("H1", "Wetter"), el("P", "12 Grad")])).not.toContain(false);
  });

  it("asserts nothing about scripts, so a declared script that fails to load surfaces only through load evidence", () => {
    const labels = buildBehavioralRecipe("static_page").evaluate.map((e) => e.label);
    expect(labels).toEqual(["visible text"]);
  });

  it("still fails a page with no visible text", () => {
    expect(runAsserts([el("SCRIPT", "x = 1")])).toContain(false);
  });
});
