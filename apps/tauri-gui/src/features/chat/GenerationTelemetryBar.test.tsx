// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ShownGenerationPhase } from "@mokun/runtime/ipc/browser";
import { GenerationTelemetryBar } from "./GenerationTelemetryBar.js";
import type { LiveRail } from "./use-live-rail.js";

const live = (over: Partial<LiveRail>): LiveRail => ({
  planItemId: null,
  hasHeader: false,
  runningStep: null,
  failure: null,
  failureShown: false,
  failureContinues: false,
  ...over
});

describe("GenerationTelemetryBar", () => {
  it("renders nothing when idle", () => {
    const { container } = render(
      <GenerationTelemetryBar mode="light" generating={false} scalars={{ tokensPerSecond: 10 }} />
    );
    expect(container.firstChild).toBeNull();
  });

  it("shows whimsical idle microcopy while generating without stream or tool", () => {
    render(<GenerationTelemetryBar mode="light" generating scalars={{}} surface="code" />);
    const status = screen.getByRole("status");
    expect(status.textContent?.endsWith("…")).toBe(true);
  });

  it("names the running call from its step, not from the tool name", () => {
    const runningStep = {
      id: "s1",
      kind: "tool",
      phase: "running",
      title: "Reading",
      subtitle: "notes/tides.md",
      summary: "",
      icon: "read"
    } as const;
    render(
      <GenerationTelemetryBar mode="dark" generating scalars={{}} live={live({ runningStep })} />
    );
    expect(screen.getByRole("status").textContent).toBe("Reading… notes/tides.md");
  });

  it("says what a run waits for, in the runtime's own words for it", () => {
    const waiting = (generationPhase: ShownGenerationPhase) =>
      render(<GenerationTelemetryBar mode="light" generating scalars={{ generationPhase }} />);
    waiting("awaiting_permission");
    expect(screen.getByText("Waiting for your approval…")).toBeDefined();
    waiting("waiting_provider");
    expect(screen.getByText("Waiting for provider…")).toBeDefined();
    waiting("loading_model");
    expect(screen.getByText("Loading the model…")).toBeDefined();
    const loadingText = "Loading the model. This is slow.";
    const scalars = { generationPhase: "loading_model" };
    render(
      <GenerationTelemetryBar mode="light" generating scalars={scalars} loadingText={loadingText} />
    );
    expect(screen.getByText(loadingText)).toBeDefined();
    waiting("waiting_for_model");
    expect(screen.getByText("Waiting for another chat to finish…")).toBeDefined();
  });

  it("hides when answer tokens are already streaming", () => {
    const { container } = render(
      <GenerationTelemetryBar mode="light" generating scalars={{}} streamingText="Hello there" />
    );
    expect(container.firstChild).toBeNull();
  });

  const failed = { generationPhase: "failed", generationNotice: "Provider unreachable: refused." };

  it("shows the failure row's title, summary and icon", () => {
    const failure = { title: "Provider unreachable", detail: "Refused.", icon: "offline" } as const;
    render(
      <GenerationTelemetryBar
        mode="light"
        generating={false}
        scalars={failed}
        live={live({ failure })}
      />
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Provider unreachable");
    expect(status.textContent).toContain("Refused.");
    expect(status.querySelector('[data-phosphor="wifi-slash"]')).not.toBeNull();
  });

  it("shows the notice unsplit when there is no failure row", () => {
    render(<GenerationTelemetryBar mode="light" generating={false} scalars={failed} />);
    expect(screen.getByRole("status").textContent).toBe("Provider unreachable: refused.");
  });
});
