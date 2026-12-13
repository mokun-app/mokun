// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDesignSetup, type DesignSetupPort, type DesignSource } from "./use-design-setup.js";

function setup(
  prepared: Record<string, unknown> | (() => Promise<Record<string, unknown>>),
  link?: DesignSetupPort["linkRepository"]
) {
  const port: DesignSetupPort = {
    pick: vi.fn(
      async (kind): Promise<DesignSource | null> => ({
        grantId: `g-${kind}`,
        name: `${kind}.x`,
        kind
      })
    ),
    prepare: vi.fn(async () => (typeof prepared === "function" ? prepared() : prepared)),
    linkRepository: link
  };
  const adopt = vi.fn(async () => undefined);
  const refreshProjects = vi.fn(async () => undefined);
  const hook = renderHook(() =>
    useDesignSetup({ connectionId: "c1", port, adopt, refreshProjects })
  );
  return { hook, port, adopt, refreshProjects };
}

describe("useDesignSetup", () => {
  it("lets the host create the project with the form and the picked grants, then opens it", async () => {
    const { hook, port, adopt } = setup({
      success: true,
      project: { id: "p-acme" },
      warnings: ["big.fig was too large"]
    });
    act(() => hook.result.current.start());
    act(() => hook.result.current.setForm({ name: "Acme", notes: "Warm" }));
    act(() => hook.result.current.setRepositoryDraft("acme/ui"));
    await act(async () => hook.result.current.pick("fig"));
    await act(async () => hook.result.current.pick("office"));
    await act(async () => hook.result.current.continueToGeneration());
    expect(port.prepare).toHaveBeenCalledWith(
      "c1",
      { name: "Acme", notes: "Warm", githubUrls: ["https://github.com/acme/ui"] },
      [
        { grantId: "g-fig", name: "fig.x", kind: "fig" },
        { grantId: "g-office", name: "office.x", kind: "office" }
      ]
    );
    expect(adopt).toHaveBeenCalledWith("p-acme", ["big.fig was too large"]);
    expect(hook.result.current.open).toBe(false);
  });

  it("names an older runtime instead of asking for the picks again", async () => {
    const { hook, adopt } = setup({
      success: false,
      error: "Unknown action: createDesignSystemSetupProject"
    });
    act(() => hook.result.current.start());
    act(() => hook.result.current.setForm({ name: "Acme" }));
    await act(async () => hook.result.current.continueToGeneration());
    expect(adopt).not.toHaveBeenCalled();
    expect(hook.result.current.error).toMatch(/older than the app/);
    expect(hook.result.current.open).toBe(true);
  });

  it("shows the host's refusal and drops only the consumed picks", async () => {
    let release: (value: Record<string, unknown>) => void = () => undefined;
    const { hook, adopt } = setup(
      () =>
        new Promise<Record<string, unknown>>((resolve) => {
          release = resolve;
        })
    );
    act(() => hook.result.current.start());
    act(() => hook.result.current.setForm({ name: "Acme" }));
    await act(async () => hook.result.current.pick("asset"));
    let running: Promise<void> = Promise.resolve();
    act(() => {
      running = hook.result.current.continueToGeneration();
    });
    expect(hook.result.current.preparing).toBe(true);
    // Back and new picks are refused while the sources are read.
    act(() => hook.result.current.close());
    expect(hook.result.current.open).toBe(true);
    await act(async () => hook.result.current.pick("folder"));
    expect(hook.result.current.sources.map((source) => source.kind)).toEqual(["asset"]);
    await act(async () => {
      release({ success: false, error: "No space" });
      await running;
    });
    expect(adopt).not.toHaveBeenCalled();
    expect(hook.result.current.error).toBe("No space Pick the folders and files again.");
    expect(hook.result.current.sources).toEqual([]);
    expect(hook.result.current.open).toBe(true);
    expect(hook.result.current.preparing).toBe(false);
  });

  it("lets a late answer of a form that was left list the project without closing the new form", async () => {
    let release: (value: Record<string, unknown>) => void = () => undefined;
    const { hook, adopt, refreshProjects } = setup(
      () =>
        new Promise<Record<string, unknown>>((resolve) => {
          release = resolve;
        })
    );
    act(() => hook.result.current.start());
    act(() => hook.result.current.setForm({ name: "Acme" }));
    let running: Promise<void> = Promise.resolve();
    act(() => {
      running = hook.result.current.continueToGeneration();
    });
    // A restart (the form is shown again) while the first run is still in flight.
    act(() => hook.result.current.start());
    act(() => hook.result.current.setForm({ name: "Second" }));
    await act(async () => {
      release({ success: true, project: { id: "p-old" } });
      await running;
    });
    expect(adopt).not.toHaveBeenCalled();
    expect(refreshProjects).toHaveBeenCalled();
    expect(hook.result.current.open).toBe(true);
    expect(hook.result.current.form.name).toBe("Second");
  });

  it("refuses a link that is not one and links a repository through the host", async () => {
    const link = vi.fn(async () => ({ success: true }));
    const { hook, refreshProjects } = setup({}, link);
    act(() => hook.result.current.setRepositoryDraft("not a link"));
    act(() => {
      expect(hook.result.current.addRepository()).toBe(false);
    });
    expect(hook.result.current.error).toMatch(/not a repository link/);
    let reason: string | null = "unset";
    await act(async () => {
      reason = await hook.result.current.linkRepository("p1", "acme/ui");
    });
    expect(reason).toBe(null);
    expect(link).toHaveBeenCalledWith("c1", "p1", "https://github.com/acme/ui");
    expect(refreshProjects).toHaveBeenCalled();
  });

  it("returns the runtime's reason for a repository that was not linked", async () => {
    const link = vi.fn(async () => ({ success: false, error: "Authentication failed" }));
    const { hook, refreshProjects } = setup({}, link);
    let reason: string | null = null;
    await act(async () => {
      reason = await hook.result.current.linkRepository("p1", "acme/ui");
    });
    expect(reason).toBe("Authentication failed");
    expect(refreshProjects).not.toHaveBeenCalled();
  });

  it("sends the listed websites with the form, counting a typed one that was not added yet", async () => {
    const { hook, port, adopt } = setup({
      success: true,
      project: { id: "p-acme" },
      warnings: ["https://gone.example could not be read"]
    });
    act(() => hook.result.current.start());
    act(() => hook.result.current.setForm({ name: "Acme" }));
    act(() => hook.result.current.setWebsiteDraft("acme.example"));
    act(() => {
      expect(hook.result.current.addWebsite()).toBe(true);
    });
    expect(hook.result.current.form.websiteUrls).toEqual(["https://acme.example/"]);
    expect(hook.result.current.websiteDraft).toBe("");
    act(() => hook.result.current.setWebsiteDraft("https://gone.example/brand"));
    await act(async () => hook.result.current.continueToGeneration());
    expect(port.prepare).toHaveBeenCalledWith(
      "c1",
      { name: "Acme", urls: ["https://acme.example/", "https://gone.example/brand"] },
      []
    );
    // A site that failed is told in the project's notes, the rest of the setup stands.
    expect(adopt).toHaveBeenCalledWith("p-acme", ["https://gone.example could not be read"]);
  });

  it("refuses a website that is not https and keeps the form waiting", async () => {
    const { hook, port } = setup({ success: true, project: { id: "p" } });
    act(() => hook.result.current.start());
    act(() => hook.result.current.setForm({ name: "Acme" }));
    act(() => hook.result.current.setWebsiteDraft("http://acme.example"));
    act(() => {
      expect(hook.result.current.addWebsite()).toBe(false);
    });
    expect(hook.result.current.error).toMatch(/not an https website address/);
    await act(async () => hook.result.current.continueToGeneration());
    expect(port.prepare).not.toHaveBeenCalled();
    act(() => hook.result.current.setWebsiteDraft(""));
    act(() => hook.result.current.removeWebsite("https://nothing.example/"));
    expect(hook.result.current.form.websiteUrls).toEqual([]);
  });

  it("links a website to an open design through the same host call", async () => {
    const link = vi.fn(async () => ({ success: true }));
    const { hook, refreshProjects } = setup({}, link);
    let reason: string | null = "unset";
    await act(async () => {
      reason = await hook.result.current.linkRepository("p1", "https://brand.example.com/about");
    });
    expect(reason).toBe(null);
    expect(link).toHaveBeenCalledWith("c1", "p1", "https://brand.example.com/about");
    expect(refreshProjects).toHaveBeenCalled();
    await act(async () => {
      reason = await hook.result.current.linkRepository("p1", "ftp://nope");
    });
    expect(reason).toMatch(/neither a repository link nor an https website address/);
  });

  it("shows the runtime's reason for a website it refused or could not capture", async () => {
    const link = vi.fn(async () => ({ success: false, error: "That address is not allowed." }));
    const { hook } = setup({}, link);
    let reason: string | null = null;
    await act(async () => {
      reason = await hook.result.current.linkRepository("p1", "https://intranet.example/");
    });
    expect(reason).toBe("That address is not allowed.");
    const silent = setup(
      {},
      vi.fn(async () => ({ success: false }))
    );
    await act(async () => {
      reason = await silent.hook.result.current.linkRepository("p1", "https://a.example/");
    });
    expect(reason).toBe("The website could not be read.");
  });
});
