// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const mermaid = vi.hoisted(() => {
  const state = { active: 0, overlap: false };
  return {
    state,
    initialize: vi.fn(),
    render: vi.fn(async (id: string, code: string) => {
      state.active += 1;
      if (state.active > 1) state.overlap = true;
      await new Promise((resolve) => setTimeout(resolve, 1));
      state.active -= 1;
      if (code.includes("bogus")) throw new Error("bad diagram");
      return { svg: `<svg id="${id}" width="100%" viewBox="0 0 300 200"><g/></svg>` };
    })
  };
});
vi.mock("mermaid", () => ({ default: mermaid }));

async function load() {
  vi.resetModules();
  return import("./diagram-renderer.js");
}

beforeEach(() => {
  mermaid.initialize.mockClear();
  mermaid.render.mockClear();
  mermaid.state.overlap = false;
});

describe("renderDiagram", () => {
  it("configures Mermaid only when the theme changes", async () => {
    const { renderDiagram } = await load();
    await renderDiagram("graph TD; A-->B", "light");
    await renderDiagram("graph TD; B-->C", "light");
    expect(mermaid.initialize).toHaveBeenCalledTimes(1);
    const config = mermaid.initialize.mock.calls[0]![0] as Record<string, unknown>;
    expect(config.securityLevel).toBe("strict");
    expect(config.theme).toBe("base");
    await renderDiagram("graph TD; C-->D", "dark");
    expect(mermaid.initialize).toHaveBeenCalledTimes(2);
  });

  it("renders one diagram at a time", async () => {
    const { renderDiagram } = await load();
    await Promise.all(
      ["a", "b", "c", "d"].map((id) => renderDiagram(`graph TD; ${id}-->z`, "light"))
    );
    expect(mermaid.render).toHaveBeenCalledTimes(4);
    expect(mermaid.state.overlap).toBe(false);
  });

  it("caches by source and theme, and shares an in-flight render", async () => {
    const { renderDiagram, cachedDiagram } = await load();
    const [first, second] = await Promise.all([
      renderDiagram("graph TD; S-->T", "light"),
      renderDiagram("graph TD; S-->T", "light")
    ]);
    expect(second).toBe(first);
    expect(mermaid.render).toHaveBeenCalledTimes(1);
    expect(cachedDiagram("graph TD; S-->T", "light")).toBe(first);
    expect(cachedDiagram("graph TD; S-->T", "dark")).toBeUndefined();
    await renderDiagram("graph TD; S-->T", "dark");
    expect(mermaid.render).toHaveBeenCalledTimes(2);
  });

  it("returns display markup with the viewBox as natural size", async () => {
    const { renderDiagram } = await load();
    const diagram = await renderDiagram("graph TD; N-->M", "light");
    expect(diagram.size).toEqual({ width: 300, height: 200 });
    expect(diagram.svg).toContain('width="100%" height="100%"');
  });

  it("evicts the least recently used diagram beyond the bound", async () => {
    const { renderDiagram, cachedDiagram } = await load();
    await renderDiagram("graph TD; first-->x", "light");
    for (let i = 0; i < 48; i += 1) await renderDiagram(`graph TD; n${i}-->x`, "light");
    expect(cachedDiagram("graph TD; first-->x", "light")).toBeUndefined();
    expect(cachedDiagram("graph TD; n47-->x", "light")).toBeDefined();
  });

  it("rejects a source Mermaid cannot draw and keeps the queue moving", async () => {
    const { renderDiagram } = await load();
    await expect(renderDiagram("bogus", "light")).rejects.toThrow("bad diagram");
    await expect(renderDiagram("graph TD; ok-->ok", "light")).resolves.toBeDefined();
  });
});
