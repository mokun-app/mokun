// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ShownGenerationPhase } from "@mokun/runtime/ipc/browser";
import { GenerationTelemetryBar } from "./GenerationTelemetryBar.js";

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

  it("prefers the active-tool label over idle microcopy", () => {
    render(
      <GenerationTelemetryBar
        mode="dark"
        generating
        scalars={{ activeTool: "workspace_read" }}
        surface="code"
      />
    );
    expect(screen.getByText("Reading the code…")).toBeDefined();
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

  it("shows the failure kind's class copy when the notice has no title", () => {
    render(
      <GenerationTelemetryBar
        mode="light"
        generating={false}
        scalars={{
          generationPhase: "failed",
          generationNotice: "HTTP 429",
          generationFailureKind: "rate_limited"
        }}
      />
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Rate limited");
    expect(status.textContent).toContain("The provider is temporarily limiting requests.");
  });

  it("splits the runtime's Title: detail failure notice", () => {
    render(
      <GenerationTelemetryBar
        mode="light"
        generating={false}
        scalars={{ generationPhase: "failed", generationNotice: "Provider unreachable: refused." }}
      />
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Provider unreachable");
    expect(status.textContent).toContain("refused");
  });
});
