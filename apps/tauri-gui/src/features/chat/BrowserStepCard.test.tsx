// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatStepView } from "../../domain/presentation.js";
import { readTurnStep } from "../../domain/presentation.js";
import type { BrowserStepCardView } from "../../domain/presentation-browser-step.js";
import { BrowserStepCard } from "./BrowserStepCard.js";
import { hiddenSteps } from "./BrowserStepList.js";
import { BrowserStepHostProvider, createBrowserStepHost } from "./browser-step-host.js";
import { projectRail } from "./rail-rows.js";
import { railRowViews } from "./rail-row-view.js";
import { TurnRailRows } from "./TurnRailRows.js";
import { fakePort } from "../browser/browser-test-support.js";

afterEach(cleanup);

const step = (id: string, extra: Record<string, unknown> = {}): ChatStepView =>
  readTurnStep({
    id,
    kind: "tool",
    phase: "completed",
    title: "Browser",
    summary: "",
    toolName: "browser",
    ...extra
  })!;

const card: BrowserStepCardView = {
  stepIds: ["b1", "b2", "b3"],
  phase: "completed",
  count: 3,
  host: "localhost:5173",
  title: "Browser · localhost:5173 · 3 steps",
  steps: [
    { stepId: "b1", label: "Opens /login", phase: "completed" },
    { stepId: "b2", label: "Types e-mail", phase: "completed" },
    { stepId: "b3", label: "Clicks “Sign in”", phase: "completed" }
  ],
  show: { url: "http://localhost:5173/login", tabId: "t1" }
};

const steps = [
  step("b1", { browser: { card } }),
  step("b2", { browser: { foldedInto: "b1" } }),
  step("b3", { browser: { foldedInto: "b1" } })
];

describe("browser step card in the rail", () => {
  it("projects the stretch as one row: folded steps are no rows", () => {
    const projection = projectRail(steps, false);
    expect(projection.rows).toHaveLength(1);
    expect(projection.rows[0]?.stepIds).toEqual(["b1"]);
  });

  it("draws the card as a header with the state, a window with the address, and the newest steps", () => {
    const views = railRowViews(projectRail(steps, false), steps);
    const { container } = render(
      <TurnRailRows
        mode="light"
        chatFontSize={14}
        views={views}
        from={0}
        liveThought={undefined}
        collapsible={false}
        thoughtsOf={() => ""}
        liveReasoning={undefined}
        liveReasoningNotice={undefined}
      />
    );
    expect(container.querySelectorAll('[data-kind="browser-card"]')).toHaveLength(1);
    expect(container.querySelector('[data-role="browser-card-status-text"]')?.textContent).toBe(
      "Done · 3 steps"
    );
    expect(container.querySelector('[data-role="browser-card-address"]')?.textContent).toBe(
      "localhost:5173/login"
    );
    expect(container.querySelector('[data-role="browser-card-title"]')).toBeNull();
    expect(container.querySelector('[data-role="browser-card-steps-toggle"]')).toBeNull();
    const labels = container.querySelectorAll('[data-role="browser-card-steps"] li');
    expect([...labels].map((entry) => entry.lastElementChild?.textContent)).toEqual([
      "Opens /login",
      "Types e-mail",
      "Clicks “Sign in”"
    ]);
  });

  it("folds the older steps behind a toggle once there are more than three", () => {
    const many: BrowserStepCardView = {
      ...card,
      count: 5,
      steps: ["a", "b", "c", "d", "e"].map((id) => ({
        stepId: id,
        label: `step ${id}`,
        phase: "completed" as const
      }))
    };
    const { container } = render(
      <ul>
        <BrowserStepCard mode="light" card={many} chatFontSize={14} />
      </ul>
    );
    const toggle = container.querySelector('[data-role="browser-card-steps-toggle"]')!;
    expect(toggle.textContent).toContain("2 earlier steps");
    expect(container.querySelectorAll('[data-role="browser-card-steps"] li')).toHaveLength(3);
    fireEvent.click(toggle);
    expect(container.querySelectorAll('[data-role="browser-card-steps"] li')).toHaveLength(5);
    expect(hiddenSteps(5, false)).toBe(2);
    expect(hiddenSteps(5, true)).toBe(0);
  });

  it("says only the step in progress while running, and a one-call stretch stays a normal row", () => {
    const running: BrowserStepCardView = {
      ...card,
      phase: "running",
      steps: [card.steps[0]!, { ...card.steps[1]!, phase: "running" as const }, card.steps[2]!]
    };
    const { container } = render(
      <ul>
        <BrowserStepCard mode="light" card={running} chatFontSize={14} />
      </ul>
    );
    expect(container.querySelector('[data-role="browser-card-status-text"]')?.textContent).toBe(
      "Working · 3 steps"
    );
    expect(
      container.querySelector('[data-role="browser-card-steps"] [data-current="true"]')
        ?.lastElementChild?.textContent
    ).toBe("Types e-mail");
    const single = [
      step("c1", { browser: { card: { ...card, count: 1, steps: [card.steps[0]!] } } })
    ];
    expect(projectRail(single, false).rows).toHaveLength(1);
    const { container: c2 } = render(
      <TurnRailRows
        mode="light"
        chatFontSize={14}
        views={railRowViews(projectRail(single, false), single)}
        from={0}
        liveThought={undefined}
        collapsible={false}
        thoughtsOf={() => ""}
        liveReasoning={undefined}
        liveReasoningNotice={undefined}
      />
    );
    expect(c2.querySelector('[data-kind="browser-card"]')).toBeNull();
  });

  it("shows the page in the pane through the host", () => {
    const port = fakePort();
    const reveal = vi.fn();
    const tabs = [
      { id: "t1", title: "", url: "http://localhost:5173/login", active: false, crashed: false }
    ];
    const { container } = render(
      <BrowserStepHostProvider port={port} reveal={reveal} tabs={tabs}>
        <ul>
          <BrowserStepCard mode="light" card={card} chatFontSize={14} />
        </ul>
      </BrowserStepHostProvider>
    );
    expect(screen.getByRole("button", { name: /^Open in browser: / })).toBeTruthy();
    fireEvent.click(container.querySelector('[data-role="browser-card-show"]')!);
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(port.navigate).toHaveBeenCalledWith({ action: "selectTab", tabId: "t1" });
  });

  it("opens the pane from the window; the step toggle is a control of its own", () => {
    const reveal = vi.fn();
    const { container } = render(
      <BrowserStepHostProvider port={fakePort()} reveal={reveal} tabs={[]}>
        <ul>
          <BrowserStepCard mode="light" card={card} chatFontSize={14} />
        </ul>
      </BrowserStepHostProvider>
    );
    fireEvent.click(container.querySelector('[data-role="browser-card-window-open"]')!);
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it("titles the card with the open tab's page title over its address", () => {
    const tabs = [
      {
        id: "t1",
        title: "Sign in",
        url: "http://localhost:5173/login",
        active: true,
        crashed: false
      }
    ];
    const { container } = render(
      <BrowserStepHostProvider port={fakePort()} reveal={vi.fn()} tabs={tabs}>
        <ul>
          <BrowserStepCard mode="light" card={card} chatFontSize={14} />
        </ul>
      </BrowserStepHostProvider>
    );
    expect(container.querySelector('[data-role="browser-card-title"]')?.textContent).toBe(
      "Sign in"
    );
    expect(container.querySelector('[data-role="browser-card-address"]')?.textContent).toBe(
      "localhost:5173/login"
    );
  });

  describe("for steps in the user's own browser", () => {
    const own = readTurnStep({
      id: "o1",
      kind: "tool",
      phase: "completed",
      title: "Browser",
      summary: "",
      toolName: "browser",
      browser: {
        card: {
          ...card,
          show: undefined,
          host: "garden.example",
          title: "Microsoft Edge · garden.example · 3 steps",
          ownBrowser: "Microsoft Edge"
        }
      }
    })!.browser!.card!;
    const renderOwn = (shown: BrowserStepCardView) =>
      render(
        <BrowserStepHostProvider port={fakePort()} reveal={vi.fn()} tabs={[]}>
          <ul>
            <BrowserStepCard mode="light" card={shown} chatFontSize={14} />
          </ul>
        </BrowserStepHostProvider>
      ).container;

    it("names the browser and the page, and leads nowhere in the pane", () => {
      const container = renderOwn(own);
      expect(container.querySelector('[data-role="browser-card-header"]')?.textContent).toContain(
        "Microsoft Edge"
      );
      expect(container.querySelector('[data-role="browser-card-title"]')?.textContent).toBe(
        "garden.example"
      );
      expect(container.querySelector('[data-role="browser-card-window"]')).toBeNull();
      expect(screen.queryByRole("button", { name: /Open in browser/ })).toBeNull();
      expect(screen.queryByRole("button", { name: "Save as flow" })).toBeNull();
    });

    it("shows a screenshot in the window, which opens nothing", () => {
      const container = renderOwn({ ...own, image: "shots/beds.png" });
      expect(container.querySelector('[data-role="browser-card-address"]')?.textContent).toBe(
        "garden.example"
      );
      expect(container.querySelector('[data-role="browser-card-title"]')).toBeNull();
      expect(container.querySelector('[data-role="browser-card-window-open"]')).toBeNull();
    });
  });

  it("names the failure on a failed card", () => {
    const failed: BrowserStepCardView = {
      ...card,
      phase: "failed",
      steps: [card.steps[0]!, { ...card.steps[1]!, phase: "failed" as const }, card.steps[2]!]
    };
    const { container } = render(
      <ul>
        <BrowserStepCard mode="light" card={failed} chatFontSize={14} />
      </ul>
    );
    expect(container.querySelector('[data-role="browser-card-status-text"]')?.textContent).toBe(
      "Failed · 3 steps"
    );
    expect(
      container.querySelector('[data-role="browser-card-steps"] [data-phase="failed"]')
        ?.lastElementChild?.textContent
    ).toBe("Types e-mail");
  });
});

describe("save as Ablauf on the step card", () => {
  const renderCard = (port: ReturnType<typeof fakePort>, phase: BrowserStepCardView["phase"]) =>
    render(
      <BrowserStepHostProvider port={port} reveal={vi.fn()} tabs={[]}>
        <ul>
          <BrowserStepCard mode="light" card={{ ...card, phase }} chatFontSize={14} />
        </ul>
      </BrowserStepHostProvider>
    );
  const saveAs = async (name: string): Promise<void> => {
    fireEvent.click(screen.getByRole("button", { name: "Save as flow" }));
    fireEvent.change(await screen.findByLabelText("Flow name"), { target: { value: name } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
  };

  it("is offered only on a finished card, beside the open button", () => {
    renderCard(fakePort(), "completed");
    expect(screen.queryByRole("button", { name: "Save as flow" })).not.toBeNull();
    cleanup();
    renderCard(fakePort(), "running");
    expect(screen.queryByRole("button", { name: "Save as flow" })).toBeNull();
  });

  it("saves the card's steps under the typed name and says how many", async () => {
    const port = fakePort();
    vi.mocked(port.saveWorkflow).mockResolvedValue({ kind: "saved", name: "Login", steps: 3 });
    const { container } = renderCard(port, "completed");
    await saveAs(" Login ");
    await waitFor(() =>
      expect(container.querySelector('[data-role="browser-card-saved"]')?.textContent).toBe(
        "Flow “Login” saved · 3 steps"
      )
    );
    expect(port.saveWorkflow).toHaveBeenCalledWith(["b1", "b2", "b3"], "Login", false);
  });

  it("asks before replacing a name that exists, then saves with replace", async () => {
    const port = fakePort();
    vi.mocked(port.saveWorkflow)
      .mockResolvedValueOnce({ kind: "exists" })
      .mockResolvedValueOnce({ kind: "saved", name: "Login", steps: 3 });
    renderCard(port, "completed");
    await saveAs("Login");
    fireEvent.click(await screen.findByRole("button", { name: "Replace" }));
    await waitFor(() =>
      expect(port.saveWorkflow).toHaveBeenLastCalledWith(["b1", "b2", "b3"], "Login", true)
    );
  });

  it("shows the runtime's reason inline when saving fails", async () => {
    const port = fakePort();
    vi.mocked(port.saveWorkflow).mockResolvedValue({ kind: "failed", reason: "No page steps" });
    renderCard(port, "completed");
    await saveAs("Login");
    expect((await screen.findByRole("alert")).textContent).toContain("No page steps");
  });
});

describe("browser step host", () => {
  it("opens a dev link in the pane (selecting an open tab, else navigating) and others externally", async () => {
    const port = fakePort();
    vi.mocked(port.isDevOrigin).mockImplementation(async (url) => url.includes("localhost"));
    const reveal = vi.fn();
    const host = createBrowserStepHost(port, reveal, () => [
      { id: "t1", title: "", url: "http://localhost:5173/", active: true, crashed: false }
    ]);
    host.openLink("http://localhost:5173/");
    await vi.waitFor(() =>
      expect(port.navigate).toHaveBeenCalledWith({ action: "selectTab", tabId: "t1" })
    );
    host.openLink("http://localhost:5173/new");
    await vi.waitFor(() =>
      expect(port.navigate).toHaveBeenCalledWith({ url: "http://localhost:5173/new" })
    );
    host.openLink("https://example.com/");
    await vi.waitFor(() =>
      expect(port.openExternally).toHaveBeenCalledWith("https://example.com/")
    );
    expect(reveal).toHaveBeenCalledTimes(2);
  });

  it("only reveals the pane when no tab fits a step card", () => {
    const port = fakePort();
    const reveal = vi.fn();
    createBrowserStepHost(port, reveal, () => []).show({ url: "http://localhost:5173/" });
    expect(reveal).toHaveBeenCalled();
    expect(port.navigate).not.toHaveBeenCalled();
  });
});
