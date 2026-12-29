// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { NativeChatDrop } from "../../infrastructure/tauri/chat-drop-bridge.js";
import { designNameFromBrief } from "../../app/use-design-create.js";
import type { DesignPackView } from "../../domain/design-catalog.js";
import { DesignOverview } from "./DesignOverview.js";

const bridge = vi.hoisted(() => ({ handler: null as ((event: NativeChatDrop) => void) | null }));

vi.mock("../../infrastructure/tauri/chat-drop-bridge.js", () => ({
  subscribeNativeChatDrop: async (handler: (event: NativeChatDrop) => void) => {
    bridge.handler = handler;
    return () => undefined;
  }
}));

const pack: DesignPackView = {
  available: true,
  outputTypes: [
    { id: "deck", title: "Slides", icon: "presentation-chart" },
    { id: "app_mockup", title: "App mockup", icon: "rocket-launch" }
  ],
  templates: [
    { id: "html-ppt-pitch-deck", outputType: "deck", title: "Pitch Deck", description: "" },
    { id: "mobile-app", outputType: "app_mockup", title: "Mobile App", description: "" }
  ],
  designSystems: [
    { id: "minimal", title: "Minimal", category: "", summary: "", swatches: ["#111111"] }
  ]
};

describe("DesignOverview", () => {
  it("fills the brief once from a draft handed over by another surface", () => {
    const taken = vi.fn();
    render(
      <DesignOverview
        mode="light"
        pack={pack}
        projects={[]}
        covers={{}}
        creating={false}
        error={null}
        onCreate={async () => null}
        onOpen={() => {}}
        briefSeed={{ text: "A pricing page", nonce: 1 }}
        onBriefSeedTaken={taken}
      />
    );
    expect((screen.getByLabelText("Design brief") as HTMLTextAreaElement).value).toBe(
      "A pricing page"
    );
    expect(taken).toHaveBeenCalledTimes(1);
  });

  it("creates a design from brief, output type, template and design system", () => {
    const onCreate = vi.fn(async () => "p1");
    render(
      <DesignOverview
        mode="light"
        pack={pack}
        projects={[]}
        covers={{}}
        creating={false}
        error={null}
        onCreate={onCreate}
        onOpen={() => {}}
      />
    );
    const create = screen.getByRole("button", { name: "Create design" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Design brief"), {
      target: { value: "Fitness onboarding" }
    });
    // Without a catalog default nothing is preselected: the user picks what they make.
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "App mockup" }));
    // A type starts blank; a template is the user's pick.
    expect(screen.getByRole("radio", { name: "From scratch" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    fireEvent.click(screen.getByRole("radio", { name: "Mobile App" }));
    // The design system lives in the composer's dropdown.
    fireEvent.click(screen.getByRole("button", { name: "Design system" }));
    fireEvent.click(screen.getByRole("radio", { name: /Minimal/ }));
    expect(screen.queryByRole("dialog", { name: "Design systems" })).toBeNull();
    expect(screen.getByRole("button", { name: "Design system" }).textContent).toContain("Minimal");
    fireEvent.click(create);
    expect(onCreate).toHaveBeenCalledWith({
      brief: "Fitness onboarding",
      outputType: "app_mockup",
      template: "mobile-app",
      designSystem: "minimal"
    });
    expect(screen.getByText("Start your first design")).toBeTruthy();
  });

  it("draws the template tiles in the design system the composer chose", () => {
    const load = vi.fn();
    render(
      <DesignOverview
        mode="light"
        pack={{ ...pack, defaultOutputType: "deck" }}
        projects={[]}
        covers={{}}
        creating={false}
        error={null}
        onCreate={async () => null}
        onOpen={() => {}}
        catalogPreview={{ get: () => undefined, load }}
      />
    );
    expect(load).toHaveBeenCalledWith("template", "html-ppt-pitch-deck", null);
    fireEvent.click(screen.getByRole("button", { name: "Design system" }));
    fireEvent.click(screen.getByRole("radio", { name: /Minimal/ }));
    expect(load).toHaveBeenCalledWith("template", "html-ppt-pitch-deck", "minimal");
  });

  it("selects a system right after importing it and removes an imported one with its x", async () => {
    const onCreate = vi.fn(async () => "p1");
    const onImportDesignSystem = vi.fn(async () => "acme");
    const onRemoveDesignSystem = vi.fn();
    const withImported: DesignPackView = {
      ...pack,
      defaultOutputType: "deck",
      designSystems: [
        ...pack.designSystems,
        {
          id: "acme",
          title: "Acme",
          category: "",
          summary: "",
          swatches: ["#D9480F"],
          imported: true
        }
      ]
    };
    render(
      <DesignOverview
        mode="light"
        pack={withImported}
        projects={[]}
        covers={{}}
        creating={false}
        error={null}
        onCreate={onCreate}
        onOpen={() => {}}
        onImportDesignSystem={onImportDesignSystem}
        onRemoveDesignSystem={onRemoveDesignSystem}
      />
    );
    // Only imported systems are removable.
    fireEvent.click(screen.getByRole("button", { name: "Design system" }));
    expect(screen.queryByRole("button", { name: "Remove Minimal" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Design brief"), { target: { value: "Brand site" } });
    fireEvent.click(screen.getByRole("button", { name: "Import folder…" }));
    expect(onImportDesignSystem).toHaveBeenCalledWith(true);
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /Acme/ }).getAttribute("aria-checked")).toBe("true")
    );
    // Return sends (the catalog's default type, no template unless picked).
    fireEvent.keyDown(screen.getByLabelText("Design brief"), { key: "Enter" });
    expect(onCreate).toHaveBeenCalledWith({
      brief: "Brand site",
      outputType: "deck",
      designSystem: "acme"
    });

    fireEvent.click(screen.getByRole("button", { name: "Remove Acme" }));
    // Removing asks first; nothing is removed until it is confirmed.
    expect(onRemoveDesignSystem).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onRemoveDesignSystem).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove Acme" }));
    expect(screen.getByRole("alertdialog", { name: /Remove “Acme”\?/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onRemoveDesignSystem).toHaveBeenCalledWith("acme");
    expect(screen.getByRole("radio", { name: "None" }).getAttribute("aria-checked")).toBe("true");
  });

  it("shows one tile per catalog type, the model chip, and the library tabs", () => {
    const onCreate = vi.fn(async () => "p1");
    const withNewType: DesignPackView = {
      ...pack,
      outputTypes: [
        ...pack.outputTypes,
        {
          id: "html_email",
          title: "HTML email",
          icon: "envelope",
          description: "An email that survives every inbox."
        }
      ],
      templates: [
        ...pack.templates,
        { id: "newsletter", outputType: "html_email", title: "Newsletter", description: "" }
      ]
    };
    render(
      <DesignOverview
        mode="light"
        pack={withNewType}
        projects={[]}
        covers={{}}
        creating={false}
        error={null}
        onCreate={onCreate}
        onOpen={() => {}}
        modelPicker={<button type="button">Model chip</button>}
      />
    );
    expect(screen.getByRole("heading", { name: "What should we create?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Model chip" })).toBeTruthy();
    // The blueprint backdrop is decoration: hidden from assistive tech, never a hit target.
    const grid = screen.getByTestId("design-blueprint-grid");
    expect(grid.getAttribute("aria-hidden")).toBe("true");
    expect(grid.style.pointerEvents).toBe("none");
    const email = screen.getByRole("radio", { name: "HTML email" });
    expect(email.getAttribute("title")).toBe("An email that survives every inbox.");
    // Templates tab: a template sets its type and itself in the composer.
    fireEvent.click(screen.getByRole("radio", { name: "Templates" }));
    fireEvent.click(screen.getByRole("button", { name: "Newsletter" }));
    expect(email.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Newsletter" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    // Design systems tab: a card picks the system for the next design.
    fireEvent.click(screen.getByRole("radio", { name: "Design systems" }));
    fireEvent.click(screen.getByRole("radio", { name: "Minimal" }));
    fireEvent.change(screen.getByLabelText("Design brief"), { target: { value: "Launch mail" } });
    fireEvent.click(screen.getByRole("button", { name: "Create design" }));
    expect(onCreate).toHaveBeenCalledWith({
      brief: "Launch mail",
      outputType: "html_email",
      template: "newsletter",
      designSystem: "minimal"
    });
  });

  it("lists design projects with covers and opens one", () => {
    const onOpen = vi.fn();
    render(
      <DesignOverview
        mode="dark"
        pack={pack}
        projects={[{ id: "p1", name: "Fitness", design: { outputType: "app_mockup" } }]}
        covers={{
          p1: {
            ref: "artifacts/a/a.html",
            sessionId: "s",
            modifiedAt: 1,
            imageUrl: "data:image/jpeg;base64,AA"
          }
        }}
        creating={false}
        error={null}
        onCreate={async () => null}
        onOpen={onOpen}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Open Fitness" }));
    expect(onOpen).toHaveBeenCalledWith("p1");
    expect(screen.getByRole("button", { name: "Open Fitness" }).textContent).toContain(
      "App mockup"
    );
  });

  it("shows a cover loading until the runtime answers, then the placeholder without a page", () => {
    const projects = [
      { id: "p1", name: "Fitness", design: { outputType: "app_mockup" as const } },
      { id: "p2", name: "Deck", design: { outputType: "deck" as const } }
    ];
    render(
      <DesignOverview
        mode="light"
        pack={pack}
        projects={projects}
        covers={{ p2: null }}
        creating={false}
        error={null}
        onCreate={async () => null}
        onOpen={() => {}}
      />
    );
    expect(screen.getAllByRole("status", { name: "Loading cover" })).toHaveLength(1);
    expect(
      screen
        .getByRole("button", { name: "Open Fitness" })
        .querySelector("[aria-label='Loading cover']")
    ).not.toBeNull();
  });

  it("names a project after the brief's first line, cut on graphemes", () => {
    expect(designNameFromBrief("Landing page\nwith pricing")).toBe("Landing page");
    expect(designNameFromBrief("東京".repeat(40), 10)).toBe("東京東京東京東京東…");
    expect(designNameFromBrief("   ")).toBe("Design");
  });
});

describe("DesignOverview files", () => {
  const withFile = async (created: string | null) => {
    const onCreate = vi.fn(async () => created);
    render(
      <DesignOverview
        mode="light"
        pack={{ ...pack, defaultOutputType: "deck" }}
        projects={[]}
        covers={{}}
        creating={false}
        error={null}
        onCreate={onCreate}
        onOpen={() => {}}
        onPickBriefFiles={async () => [{ grantId: "g1", name: "screen.png" }]}
      />
    );
    fireEvent.change(screen.getByLabelText("Design brief"), { target: { value: "Landing page" } });
    fireEvent.click(screen.getByRole("button", { name: "Attach screenshots or documents" }));
    await waitFor(() => expect(screen.getByText("screen.png")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Create design" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
  };

  it("keeps the picked files when the design was not created", async () => {
    await withFile(null);
    expect(screen.getByText("screen.png")).toBeTruthy();
  });

  it("clears the picked files once the design exists", async () => {
    await withFile("p1");
    await waitFor(() => expect(screen.queryByText("screen.png")).toBeNull());
  });
});

describe("DesignOverview file drop", () => {
  it("takes dropped files as brief files and refuses a folder with its reason", async () => {
    render(
      <DesignOverview
        mode="light"
        pack={{ ...pack, defaultOutputType: "deck" }}
        projects={[]}
        covers={{}}
        creating={false}
        error={null}
        onCreate={async () => null}
        onOpen={() => {}}
        onPickBriefFiles={async () => []}
      />
    );
    await waitFor(() => expect(bridge.handler).not.toBeNull());
    const card = screen.getByRole("region", { name: "New design" });
    card.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 500, bottom: 300, width: 500, height: 300 }) as DOMRect;
    const dpr = window.devicePixelRatio || 1;
    act(() =>
      bridge.handler?.({
        phase: "drop",
        x: 100 * dpr,
        y: 100 * dpr,
        grants: [{ grantId: "g1", name: "brand.pdf" }],
        rejected: [{ name: "assets", reason: "folder" }]
      })
    );
    expect(screen.getByText("brand.pdf")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("assets");
  });

  it("puts the cursor in the brief when the start page appears, so a first visit can type at once", () => {
    render(
      <DesignOverview
        mode="light"
        pack={pack}
        projects={[]}
        covers={{}}
        creating={false}
        error={null}
        onCreate={vi.fn(async () => "p1")}
        onOpen={() => {}}
      />
    );
    expect(document.activeElement).toBe(screen.getByLabelText("Design brief"));
  });

  it("creates in the folder 'New design here' preselected, until its chip is removed", () => {
    const onCreate = vi.fn(async () => "p1");
    const onClearFolder = vi.fn();
    const { rerender } = render(
      <DesignOverview
        mode="light"
        pack={{ ...pack, defaultOutputType: "deck" }}
        projects={[]}
        covers={{}}
        creating={false}
        error={null}
        onCreate={onCreate}
        onOpen={() => {}}
        folder={{ id: "f1", name: "Brand X" }}
        onClearFolder={onClearFolder}
        focusRequest={1}
      />
    );
    expect(screen.getByText("In Brand X")).toBeTruthy();
    // The sidebar's request puts the cursor in the brief.
    expect(document.activeElement).toBe(screen.getByLabelText("Design brief"));
    fireEvent.change(screen.getByLabelText("Design brief"), { target: { value: "Landing" } });
    fireEvent.click(screen.getByRole("button", { name: "Create design" }));
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ folderId: "f1" }));
    fireEvent.click(screen.getByRole("button", { name: "Create outside Brand X" }));
    expect(onClearFolder).toHaveBeenCalled();
    rerender(
      <DesignOverview
        mode="light"
        pack={{ ...pack, defaultOutputType: "deck" }}
        projects={[]}
        covers={{}}
        creating={false}
        error={null}
        onCreate={onCreate}
        onOpen={() => {}}
        folder={null}
        onClearFolder={onClearFolder}
      />
    );
    expect(screen.queryByText("In Brand X")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create design" }));
    expect((onCreate.mock.calls.at(-1) as unknown[] | undefined)?.[0]).not.toHaveProperty(
      "folderId"
    );
  });
});

describe("DesignOverview layout", () => {
  const overview = (focusRequest: number) => (
    <DesignOverview
      mode="light"
      pack={pack}
      projects={[]}
      covers={{}}
      creating={false}
      error={null}
      onCreate={async () => null}
      onOpen={() => {}}
      focusRequest={focusRequest}
    />
  );

  it("returns to the top, where the brief is, when a new design is asked for", () => {
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollTo = scrolled;
    const { rerender } = render(overview(0));
    scrolled.mockClear();
    rerender(overview(1));
    expect(scrolled).toHaveBeenCalledWith({ top: 0 });
    delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  });
});
