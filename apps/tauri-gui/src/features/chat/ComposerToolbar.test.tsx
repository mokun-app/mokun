// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Composer, type ComposerProps } from "./Composer.js";
import { ComposerProfileProvider } from "./composer-profile.js";
import { resolveClientCapabilities } from "../../domain/capabilities.js";
import { EMPTY_TOOL_DIAGNOSTICS } from "../../domain/composer-tool-surface.js";

function props(overrides: Partial<ComposerProps> = {}): ComposerProps {
  return {
    mode: "light",
    ready: true,
    generating: false,
    onSend: async () => ({ ok: true, queued: false }),
    onCancel: async () => {},
    onPatchPins: () => {},
    onLoadSkills: async () => [],
    onLoadMcpServers: async () => [],
    toolDiagnostics: EMPTY_TOOL_DIAGNOSTICS,
    ...overrides
  };
}

const labels = (): string[] =>
  screen
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? "")
    .filter(Boolean);

const visibleText = (element: Element): string => String(element.textContent).replace(/[-]/g, "");

describe("Composer bar", () => {
  it("keeps every control in one row, in fixed places", () => {
    render(
      <Composer
        {...props({
          surface: "code",
          activeModel: "/models/Qwen3.6-35B-A3B-Q8_0.gguf",
          onAttach: () => {},
          approvalMode: "accept-edits",
          onSetApprovalMode: async () => ({ success: true }),
          contextTokens: 16_384,
          maxContextTokens: 65_536,
          thinkingVariants: [{ id: "auto", label: "Auto" }],
          thinkingMode: "auto",
          capabilities: resolveClientCapabilities("macos")
        })}
      />
    );
    const bar = document.querySelector(".cx-composer-bar") as HTMLElement;
    expect(document.querySelectorAll(".cx-composer-bar")).toHaveLength(1);
    const inBar = Array.from(bar.querySelectorAll("button"), (b) => b.getAttribute("aria-label"));
    expect(inBar).toEqual([
      "Add",
      "Approval mode",
      "Model and thinking",
      "Context 16,384 / 65,536 tokens (25%)",
      "Dictate",
      "Send"
    ]);
    // No inline attach / folder / skills / MCP icons, no separate model or thinking pill.
    for (const gone of ["Attach file", "Skills", "Connectors", "Model", "Thinking level"]) {
      expect(labels()).not.toContain(gone);
    }
    const chip = screen.getByRole("button", { name: "Model and thinking" });
    expect(chip.textContent).toContain("Qwen3.6-35B-A3B-Q8_0");
    expect(chip.textContent).toContain("Auto");
  });

  it("tints the mode chip by risk and carries the tiered label classes", () => {
    const base = { onSetApprovalMode: async () => ({ success: true }) };
    const { rerender } = render(<Composer {...props({ ...base, approvalMode: "ask" })} />);
    const chip = () => screen.getByRole("button", { name: "Approval mode" });
    const neutral = chip().style.background;
    expect(chip().querySelector(".cx-mode-label")?.textContent).toBe("Ask before edits");
    rerender(<Composer {...props({ ...base, approvalMode: "full-auto" })} />);
    const warning = chip().style.background;
    rerender(<Composer {...props({ ...base, approvalMode: "plan" })} />);
    const accent = chip().style.background;
    expect(new Set([neutral, warning, accent]).size).toBe(3);
  });

  it("offers the approval mode in a chat only once a working folder is attached", () => {
    const base = {
      surface: "chat" as const,
      approvalMode: "accept-edits" as const,
      onSetApprovalMode: async () => ({ success: true })
    };
    const { rerender } = render(<Composer {...props(base)} />);
    expect(screen.queryByRole("button", { name: "Approval mode" })).toBeNull();
    rerender(<Composer {...props({ ...base, workingFolder: "/Users/alice/Notes" })} />);
    expect(screen.getByRole("button", { name: "Approval mode" })).toBeDefined();
  });

  it("carries the context share in the ring's accessible name, not as visible text", () => {
    render(
      <Composer
        {...props({
          contextTokens: 30,
          maxContextTokens: 100
        })}
      />
    );
    const ring = document.querySelector(".cx-bar-ring") as HTMLElement;
    expect(ring.getAttribute("aria-label")).toContain("30%");
    expect(ring.textContent).toBe("");
  });

  it("shows folder and MCP as chips in the context strip on the chat surface", async () => {
    render(
      <Composer
        {...props({
          surface: "chat",
          onAttach: () => {},
          onPickWorkingFolder: async () => true,
          onClearWorkingFolder: async () => true,
          workingFolder: "/Users/me/Reports",
          sessionChatMcpServers: ["github"],
          capabilities: resolveClientCapabilities("linux")
        })}
      />
    );
    expect(screen.queryByRole("button", { name: "Skills" })).toBeNull();
    const mcp = await screen.findByRole("button", { name: "Connectors" });
    expect(mcp.textContent).toContain("1 connector");
    expect(mcp.title).toBe("Connectors: Github");
    expect(screen.getByRole("group", { name: "Working folder" }).textContent).toContain("Reports");
    // Nothing of the strip lives in the bar; dictation is there but dimmed until the runtime says it can transcribe.
    const dictate = screen.getByRole("button", { name: "Dictate" });
    expect((dictate as HTMLButtonElement).disabled).toBe(true);
  });

  it("names the live skills on the skills chip", async () => {
    render(
      <Composer
        {...props({
          surface: "chat",
          activeSkillNames: ["Alpha"],
          onLoadSkills: async () => [{ id: "a", name: "Alpha", description: "" }]
        })}
      />
    );
    const chip = await screen.findByRole("button", { name: "Skills" });
    expect(chip.textContent).toContain("Alpha");
  });

  it("opens the skills picker from its chip and dismisses it with Escape", async () => {
    render(
      <Composer
        {...props({
          surface: "chat",
          activeSkillNames: ["Alpha"],
          onLoadSkills: async () => [{ id: "a", name: "Alpha", description: "" }]
        })}
      />
    );
    const trigger = await screen.findByRole("button", { name: "Skills" });
    fireEvent.click(trigger);
    expect(screen.getByRole("menu", { name: "Skills" })).toBeDefined();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu", { name: "Skills" })).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("closes a picker on an outside press and walks MCP rows with the arrow keys", async () => {
    render(
      <Composer
        {...props({
          surface: "chat",
          sessionChatMcpServers: ["github"],
          onLoadMcpServers: async () => [
            { name: "github", enabled: true },
            { name: "linear", enabled: true }
          ]
        })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Connectors" }));
    const menu = screen.getByRole("menu", { name: "Connectors" });
    await screen.findByText("Linear");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toContain("Github");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toContain("Linear");
    fireEvent.pointerDown(screen.getByLabelText("Message"));
    expect(screen.queryByRole("menu", { name: "Connectors" })).toBeNull();
  });

  it("is always the one + menu: attach, folder, skills, MCP, then the typing triggers", async () => {
    const onAttach = vi.fn();
    const onPick = vi.fn(async () => true);
    render(
      <Composer
        {...props({
          surface: "chat",
          onAttach,
          onPickWorkingFolder: onPick,
          commands: [{ id: "review", label: "Review", category: "Code", detail: "Find bugs" }],
          onSearchFiles: async () => [],
          onLoadSkills: async () => [
            { id: "a", name: "Alpha", description: "" },
            { id: "b", name: "Beta", description: "" }
          ],
          sessionChatMcpServers: ["github"]
        })}
      />
    );
    const add = screen.getByLabelText("Add");
    fireEvent.click(add);
    const menu = screen.getByRole("menu", { name: "Add" });
    await waitFor(() =>
      expect(Array.from(menu.querySelectorAll('[role="menuitem"]'), visibleText)).toEqual([
        "Attach filesImages, PDFs, documents, code",
        "Work in a folderLet Mokun read and write a local folder",
        "SkillsUse one in your next message",
        "ConnectorsGithub1",
        "Commands",
        "Mention a file"
      ])
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Skills" }));
    // Every installed skill is offered.
    expect(screen.getByRole("menu", { name: "Skills" }).textContent).toContain("Alpha");
    expect(screen.getByRole("menu", { name: "Skills" }).textContent).toContain("Beta");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu", { name: "Skills" })).toBeNull());
    fireEvent.click(add);
    fireEvent.click(screen.getByRole("menuitem", { name: "Attach files" }));
    expect(onAttach).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu", { name: "Add" })).toBeNull();
    fireEvent.click(add);
    fireEvent.click(screen.getByRole("menuitem", { name: /Work in a folder/ }));
    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
  });

  it("a skill picked in the + menu leads the draft like a typed /skill-name", async () => {
    render(
      <Composer
        {...props({
          surface: "chat",
          onPatchPins: vi.fn(),
          commands: [
            {
              id: "alpha",
              label: "Alpha",
              category: "Skill",
              detail: "",
              source: "skill",
              skillId: "a"
            }
          ],
          onLoadSkills: async () => [{ id: "a", name: "Alpha", description: "" }],
          sessionChatMcpServers: ["github"]
        })}
      />
    );
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "tidy this up" } });
    fireEvent.click(screen.getByLabelText("Add"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Skills" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Alpha/ }));
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe(
      "/alpha tidy this up"
    );
    expect(screen.queryByRole("menu", { name: "Skills" })).toBeNull();
  });

  it("types the / and # triggers from the + menu", () => {
    render(
      <Composer
        {...props({
          commands: [{ id: "review", label: "Review", category: "Code", detail: "Find bugs" }],
          onSearchFiles: async () => []
        })}
      />
    );
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.click(screen.getByLabelText("Add"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Commands" }));
    expect(box.value).toBe("/");
    expect(screen.getByRole("listbox")).toBeDefined();
    fireEvent.change(box, { target: { value: "look at" } });
    fireEvent.click(screen.getByLabelText("Add"));
    // The palette only works from the start of the draft: no Commands row once text exists.
    expect(screen.queryByRole("menuitem", { name: "Commands" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Mention a file" }));
    expect(box.value).toBe("look at #");
  });

  it("shows the active slash command as a chip once its arguments start", () => {
    render(
      <Composer
        {...props({
          commands: [{ id: "review", label: "Review", category: "Code", detail: "Find bugs" }]
        })}
      />
    );
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "/review" } });
    expect(screen.queryByRole("button", { name: "Remove /review" })).toBeNull();
    fireEvent.change(box, { target: { value: "/review the diff" } });
    expect(screen.getByTitle("Find bugs").textContent).toContain("/review");
    fireEvent.click(screen.getByRole("button", { name: "Remove /review" }));
    expect(box.value).toBe("the diff");
  });

  it("opens the context popover from the ring, with the numbers hidden too", () => {
    render(
      <Composer
        {...props({
          showTokenCounts: false,
          contextTokens: 10_000,
          maxContextTokens: 100_000
        })}
      />
    );
    // Token counts hidden: the button stays, without the numbers on the ring.
    const ring = screen.getByRole("button", { name: "Context" });
    expect(screen.queryByRole("dialog", { name: "Context" })).toBeNull();
    fireEvent.click(ring);
    const popover = screen.getByRole("dialog", { name: "Context" });
    expect(within(popover).getByText("10K")).toBeDefined();
    expect(within(popover).getByText("/ 100K tokens")).toBeDefined();
    expect(within(popover).getByText("10% used")).toBeDefined();
    fireEvent.click(ring);
    expect(screen.queryByRole("dialog", { name: "Context" })).toBeNull();
  });

  it("shows no usage card until the runtime reports tokens or cost", () => {
    const { rerender } = render(
      <Composer {...props({ contextTokens: 1, maxContextTokens: 10 })} />
    );
    fireEvent.click(screen.getByRole("button", { name: /Context/ }));
    expect(screen.queryByRole("region", { name: "Usage" })).toBeNull();
    rerender(
      <Composer
        {...props({
          contextTokens: 1,
          maxContextTokens: 10,
          usageLedger: {
            thisSubmit: { costUsd: 0.42 },
            session: {
              incomplete: false,
              promptTokens: 4_000,
              completionTokens: 200,
              costUsd: 1.5,
              eventCount: 2
            }
          }
        })}
      />
    );
    const usage = screen.getByRole("region", { name: "Usage" });
    expect(within(usage).getByText("4.2K tokens")).toBeDefined();
    expect(within(usage).getAllByTitle("Provider-reported")).toHaveLength(1);
  });

  it("sends MCP pins from the code surface too, never a goal flag", async () => {
    const onSend = vi.fn(async () => ({ ok: true, queued: false }));
    render(<Composer {...props({ onSend, surface: "code", sessionChatMcpServers: ["github"] })} />);
    const box = screen.getByLabelText("Message");
    fireEvent.change(box, { target: { value: "ship it" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith("ship it", { chatMcpServers: ["github"] })
    );
  });

  it("slims to a design chat: attach in place of +, model alone, no mode or mic, the ring kept", () => {
    render(
      <ComposerProfileProvider profile="design">
        <Composer
          {...props({
            surface: "chat",
            onAttach: () => {},
            activeModel: "/models/Qwen3.6-35B-A3B-Q8_0.gguf",
            approvalMode: "plan",
            onSetApprovalMode: async () => ({ success: true }),
            thinkingVariants: [{ id: "auto", label: "Auto" }],
            modeSlot: (
              <button type="button" aria-label="Design system">
                Design system
              </button>
            ),
            capabilities: resolveClientCapabilities("macos")
          })}
        />
      </ComposerProfileProvider>
    );
    expect(labels()).toEqual([
      "Attach file",
      "Design system",
      "Model and thinking",
      "Context",
      "Send"
    ]);
    expect(screen.getByRole("button", { name: "Model and thinking" }).textContent).not.toContain(
      "Auto"
    );
  });
});

describe("Composer send control", () => {
  it("renders the send circle: muted when empty, apricot when sendable", () => {
    render(<Composer {...props()} />);
    const send = screen.getByLabelText("Send") as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "hi" } });
    expect(send.disabled).toBe(false);
    // Raised accent surface: a top-to-bottom apricot bevel.
    expect(send.style.background).toContain("linear-gradient(180deg, rgb(255, 182, 127)");
    expect(send.style.color).toBe("rgb(58, 29, 8)");
  });

  it("shows a neutral Stop while generating with an empty field", () => {
    render(<Composer {...props({ generating: true })} />);
    const stop = screen.getByLabelText("Stop") as HTMLButtonElement;
    expect(stop.style.background).not.toContain("rgba(159, 67, 52");
    expect(screen.queryByLabelText("Queue follow-up")).toBeNull();
    expect(screen.queryByLabelText("Send")).toBeNull();
  });

  it("adds a labeled Queue pill beside Stop once there is text, and queues with Enter", async () => {
    const onSend = vi.fn(async () => ({ ok: true, queued: true }));
    render(<Composer {...props({ generating: true, onSend })} />);
    const box = screen.getByLabelText("Message");
    fireEvent.change(box, { target: { value: "then run the tests" } });
    const pill = screen.getByLabelText("Queue follow-up");
    expect(pill.textContent).toContain("Queue");
    expect(screen.getByLabelText("Stop")).toBeDefined();
    fireEvent.click(pill);
    await waitFor(() => expect(onSend).toHaveBeenCalledWith("then run the tests"));
  });

  it("shows a spinner and a disabled Stop until generation ends", () => {
    const onCancel = vi.fn(() => new Promise<void>(() => {}));
    render(<Composer {...props({ generating: true, onCancel })} />);
    const stop = screen.getByLabelText("Stop") as HTMLButtonElement;
    fireEvent.click(stop);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(stop.disabled).toBe(true);
    expect(stop.title).toBe("Stopping generation");
    expect(stop.querySelector(".cx-spinner")).not.toBeNull();
  });

  it("disables send and says why when the runtime is offline", () => {
    render(<Composer {...props({ ready: false })} />);
    const send = screen.getByLabelText("Send") as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(send.title).toBe("Runtime is not connected");
    expect(screen.getByRole("status").textContent).toContain("Not connected");
  });
});
