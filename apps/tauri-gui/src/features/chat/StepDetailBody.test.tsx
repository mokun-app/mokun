// @vitest-environment jsdom
import { withGroups } from "../../test/fixtures/turn-groups.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ChatMessage } from "../../domain/presentation.js";
import { readChatMessage } from "../../domain/presentation.js";
import type { PreviewHandle } from "../../infrastructure/tauri/desktop-bridge.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import { StepDetailProvider, type FetchStepFullText } from "./step-detail-host.js";
import { StepImageHostProvider } from "./step-image-host.js";
import { TurnSteps } from "./TurnSteps.js";
import { turnGroupExpansion } from "./turn-group-expansion.js";

// Remembered group choices outlive a mount, so each test starts from none.
afterEach(() => turnGroupExpansion.clear());

function step(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    kind: "tool",
    phase: "completed",
    title: `Ran ${id}`,
    summary: `Detail ${id}`,
    icon: "terminal",
    toolName: "shell_exec",
    toolCallId: `call-${id}`,
    ...overrides
  };
}

function toolMessage(
  callId: string,
  detail: unknown,
  extra: Record<string, unknown> = {}
): ChatMessage {
  const message = readChatMessage({
    id: `m-${callId}`,
    order: 1,
    role: "tool",
    text: "",
    toolCallId: callId,
    presentation: {
      kind: "tool",
      phase: "completed",
      title: "Ran",
      summary: "",
      icon: "terminal",
      ...(detail === undefined ? {} : { detail }),
      ...extra
    }
  });
  if (!message) throw new Error("fixture message rejected");
  return message;
}

function renderRail(
  steps: Record<string, unknown>[],
  messages: ChatMessage[],
  options: { fetchFull?: FetchStepFullText; loader?: ArtifactPreviewLoader } = {}
): void {
  render(
    <StepImageHostProvider
      loader={options.loader ?? null}
      sessionId="s-1"
      workspaceRoot="/work/demo"
    >
      <StepDetailProvider messages={messages} actions={{ fetchMessageDetails: options.fetchFull }}>
        <TurnSteps
          mode="light"
          live={false}
          turn={withGroups({ turnId: "t1", startedAt: 1, steps })}
        />
      </StepDetailProvider>
    </StepImageHostProvider>
  );
  // Every group folds under its header.
  fireEvent.click(screen.getAllByRole("button", { expanded: false })[0] as HTMLElement);
}

// The group's header may carry the call's own title; the call's chip is the last button of that name.
const rowButton = (name: RegExp): HTMLElement =>
  screen.getAllByRole("button", { name }).at(-1) as HTMLElement;

describe("expanded rail step body", () => {
  it("lists facts with selectable values and links web addresses", () => {
    renderRail(
      [step("a")],
      [
        toolMessage("call-a", {
          facts: [
            { label: "Status", value: "200 OK" },
            { label: "Page", value: "https://example.test/docs" }
          ]
        })
      ]
    );
    const line = rowButton(/Ran a/);
    expect(line.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(line);
    expect(line.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Status")).toBeTruthy();
    expect(screen.getByText("200 OK")).toBeTruthy();
    const link = screen.getByRole("link", { name: "https://example.test/docs" });
    expect(link.getAttribute("href")).toBe("https://example.test/docs");
  });

  it("draws verify checks as a checklist, monospace for code, with the failure note", () => {
    renderRail(
      [step("a")],
      [
        toolMessage("call-a", {
          facts: [{ label: "URL", value: "https://example.test/" }],
          checks: [
            { label: "#save[aria-pressed]", passed: false, code: true, note: "Element not found" },
            { label: "Title is shown", passed: true }
          ]
        })
      ]
    );
    fireEvent.click(rowButton(/Ran a/));
    const failed = screen.getByText("#save[aria-pressed]");
    expect(failed.getAttribute("title")).toBe("#save[aria-pressed]");
    expect(failed.style.fontFamily).not.toBe("");
    expect(screen.getByText("Element not found")).toBeTruthy();
    expect(screen.getByLabelText("Failed")).toBeTruthy();
    expect(screen.getByLabelText("Passed")).toBeTruthy();
    expect(screen.getByText("Title is shown").style.fontFamily).toBe("");
  });

  it("shows a listed result as records and keeps the raw output behind its control", () => {
    renderRail(
      [step("a")],
      [
        toolMessage("call-a", {
          list: {
            records: [
              {
                title: "Garden Club",
                fields: [
                  { label: "Total item count", value: "1098" },
                  { label: "Unread item count", value: "3" }
                ]
              },
              { title: "Receipts" }
            ],
            moreLabel: "+3 more",
            rawLabel: "Show raw output"
          },
          output: { preview: '{"folders":[]}', truncated: false }
        })
      ]
    );
    fireEvent.click(rowButton(/Ran a/));
    expect(screen.getByText("Garden Club")).toBeTruthy();
    expect(screen.getByText("Total item count: 1098 · Unread item count: 3")).toBeTruthy();
    expect(screen.getByText("+3 more")).toBeTruthy();
    expect(document.querySelector("[data-role='step-output']")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show raw output" }));
    expect(document.querySelector("[data-role='step-output']")?.textContent).toContain("folders");
  });

  it("draws a record with a url as a titled link with its site beside it", () => {
    renderRail(
      [step("a")],
      [
        toolMessage("call-a", {
          list: {
            records: [
              { title: "Raised beds", url: "https://garden.example/beds", site: "garden.example" },
              { title: "Plain" }
            ],
            rawLabel: "Show raw output"
          },
          output: { preview: "[]", truncated: false }
        })
      ]
    );
    fireEvent.click(rowButton(/Ran a/));
    const link = screen.getByRole("link", { name: "Raised beds" });
    expect(link.getAttribute("href")).toBe("https://garden.example/beds");
    expect(screen.getByText(/· garden.example/)).toBeTruthy();
    expect(screen.queryByText(/URL:/)).toBeNull();
    expect(screen.queryAllByRole("link")).toHaveLength(1);
  });

  it("shows the command and a non-zero exit code, and fetches the whole output on Show all", async () => {
    const fetchFull = vi.fn(async () => ({ output: "line 1\nline 2\nline 3 (whole)" }));
    renderRail(
      [step("a")],
      [
        toolMessage("call-a", {
          output: { preview: "line 1", truncated: true, command: "npm test", exitCode: 2 }
        })
      ],
      { fetchFull }
    );
    fireEvent.click(rowButton(/Ran a/));
    const block = document.querySelector("[data-role='step-output']") as HTMLElement;
    expect(block.textContent).toContain("$ npm test");
    expect(block.textContent).toContain("line 1");
    expect(screen.getByText("Exit code 2")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(block.textContent).toContain("line 3 (whole)"));
    expect(fetchFull).toHaveBeenCalledWith("m-call-a");
    expect(screen.queryByRole("button", { name: "Show all" })).toBeNull();
  });

  it("omits the exit note for code 0 and the Show all control for a whole output", () => {
    renderRail(
      [step("a")],
      [toolMessage("call-a", { output: { preview: "ok", truncated: false, exitCode: 0 } })]
    );
    fireEvent.click(rowButton(/Ran a/));
    expect(screen.queryByText(/Exit code/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Show all" })).toBeNull();
  });

  it("paints a failure in the danger color and swaps in the whole text when it was cut", async () => {
    const fetchFull = vi.fn(async () => ({ failure: "Build failed: whole reason" }));
    renderRail(
      [step("a", { phase: "failed", command: "make all" })],
      [toolMessage("call-a", { failure: "Build failed: cut", failureTruncated: true })],
      { fetchFull }
    );
    fireEvent.click(rowButton(/Ran a/));
    const failure = document.querySelector("[data-role='step-failure']") as HTMLElement;
    expect(failure.textContent).not.toContain("make all");
    await waitFor(() => expect(failure.textContent).toContain("whole reason"));
    expect(failure.hasAttribute("data-selectable")).toBe(true);
    expect(failure.style.color).not.toBe("");
  });

  it("offers a retry when the whole failure cannot be fetched", async () => {
    const fetchFull = vi.fn(async () => null);
    renderRail(
      [step("a", { phase: "failed" })],
      [toolMessage("call-a", { failure: "Cut text", failureTruncated: true })],
      { fetchFull }
    );
    fireEvent.click(rowButton(/Ran a/));
    expect(await screen.findByText("The full text could not be loaded.")).toBeTruthy();
    expect(screen.getAllByText("Cut text").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("gives a step without a body no button and shows nothing for an empty summary", () => {
    render(
      <TurnSteps
        mode="light"
        live={false}
        turn={withGroups({
          turnId: "t1",
          startedAt: 1,
          steps: [step("a", { summary: "" })]
        })}
      />
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    // Only the group's header is a button; the call's row has no body to open.
    expect(screen.getAllByRole("button")).toHaveLength(1);
    const chip = document.querySelector("[data-role='rail-chip']") as HTMLElement;
    // Title only: the empty summary neither shows nor falls back to the title a second time.
    expect(chip.textContent?.split("Ran a")).toHaveLength(2);
    expect(chip.querySelectorAll("span[style*='ellipsis']")).toHaveLength(0);
  });

  it("makes a chip a button only when it has a body to open", () => {
    renderRail(
      [step("a", { summary: "" }), step("b", { summary: "", title: "Ran b" })],
      [toolMessage("call-a", { facts: [{ label: "Status", value: "ok" }] })]
    );
    const chips = [...document.querySelectorAll<HTMLElement>("[data-role='rail-chip']")];
    expect(chips.map((chip) => chip.tagName)).toEqual(["BUTTON", "SPAN"]);
    expect(chips[0]?.getAttribute("aria-expanded")).toBe("false");
    expect(chips[1]?.hasAttribute("aria-expanded")).toBe(false);
  });
});

describe("rail step pictures", () => {
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  beforeEach(() => {
    URL.createObjectURL = vi.fn(
      (blob: Blob | MediaSource) => `blob:${String(blob instanceof Blob)}`
    );
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  });

  function loader(missing: string[] = []): ArtifactPreviewLoader {
    return {
      prepare: async (sessionId, relativePath): Promise<PreviewHandle> => {
        if (missing.includes(relativePath)) throw new Error("gone");
        return {
          previewId: relativePath,
          sessionId,
          relativePath,
          mimeType: "image/png",
          kind: "image",
          byteLength: 4
        };
      },
      read: async (handle) => ({
        mimeType: handle.mimeType,
        kind: handle.kind,
        bytes: new Uint8Array([1, 2, 3, 4])
      }),
      close: async () => undefined
    };
  }

  it("shows every picture of any tool and opens the lightbox", async () => {
    renderRail(
      [step("a", { toolName: "browser_screenshot" })],
      [toolMessage("call-a", { images: ["shots/one.png", "/work/demo/shots/two.png"] })],
      { loader: loader() }
    );
    fireEvent.click(rowButton(/Ran a/));
    const open = await screen.findByRole("button", { name: "Open one.png larger" });
    expect(await screen.findByRole("button", { name: "Open two.png larger" })).toBeTruthy();
    fireEvent.click(open);
    expect(screen.getByRole("dialog", { name: "one.png preview" })).toBeTruthy();
  });

  it("says a missing picture is gone, in the UI language, next to the ones that load", async () => {
    renderRail(
      [step("a")],
      [toolMessage("call-a", { images: ["shots/one.png", "shots/gone.png"] })],
      { loader: loader(["/work/demo/shots/gone.png"]) }
    );
    fireEvent.click(rowButton(/Ran a/));
    expect(await screen.findByText("Image no longer available")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Open one.png larger" })).toBeTruthy();
  });
});

describe("a running research call", () => {
  it("opens to the pages the runtime lists on its step", () => {
    renderRail(
      [
        step("research", {
          phase: "running",
          toolName: "deep_research",
          detail: {
            list: {
              records: [
                {
                  title: "Compost basics",
                  url: "https://garden.example/compost",
                  site: "garden.example",
                  snippet: "Layer green and brown."
                }
              ],
              rawLabel: ""
            }
          }
        })
      ],
      []
    );
    const chips = screen.getAllByRole("button", { name: /Ran research/u });
    fireEvent.click(chips[chips.length - 1] as HTMLElement);
    expect(screen.getByRole("link", { name: "Compost basics" })).toBeTruthy();
    expect(screen.getByText("Layer green and brown.")).toBeTruthy();
  });
});
