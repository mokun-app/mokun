// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { GenericSettingsSection } from "./GenericSettingsSection.js";
import { findSettingsSchema } from "./settings-schema.js";

const advanced = findSettingsSchema("advanced");
const web = findSettingsSchema("webSearch");
const memory = findSettingsSchema("memory");
const chats = findSettingsSchema("chats");
const index = findSettingsSchema("index");
const skills = findSettingsSchema("skills");
const mcp = findSettingsSchema("mcp");
if (!skills || !mcp) throw new Error("settings schema missing");
if (!chats || !advanced || !web || !memory || !index) {
  throw new Error("settings schema missing");
}

describe("GenericSettingsSection", () => {
  it("loads settings and saves a segmented field", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(
      <GenericSettingsSection
        mode="light"
        category={advanced}
        actions={{ load: vi.fn().mockResolvedValue({ toonOutput: "off" }), save }}
      />
    );
    const on = await screen.findByRole("radio", { name: "On" });
    fireEvent.click(on);
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.anything(), { toonOutput: "on" }));
  });

  it("saves the design-quality switch with every other stored key intact", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(
      <GenericSettingsSection
        mode="light"
        category={chats}
        actions={{
          load: vi.fn().mockResolvedValue({ designEverywhere: false, browserDeveloperMode: true }),
          save
        }}
      />
    );
    const toggle = await screen.findByRole("switch", { name: "Design quality in every chat" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        { designEverywhere: true, browserDeveloperMode: true },
        {
          designEverywhere: true
        }
      )
    );
  });

  it("does not write back its own copy of keys another pane changed meanwhile", async () => {
    let stored: Record<string, unknown> = { designEverywhere: false, toonOutput: "off" };
    const save = vi.fn(async (next: Record<string, unknown>) => {
      stored = next;
    });
    const actions = { load: async () => stored, save };
    render(
      <>
        <GenericSettingsSection mode="light" category={chats} actions={actions} />
        <GenericSettingsSection mode="light" category={advanced} actions={actions} />
      </>
    );
    fireEvent.click(await screen.findByRole("switch", { name: "Design quality in every chat" }));
    fireEvent.click(await screen.findByRole("radio", { name: "On" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(stored).toEqual({ designEverywhere: true, toonOutput: "on" });
  });

  it("steps a stepper within its range", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(
      <GenericSettingsSection
        mode="light"
        category={advanced}
        actions={{ load: vi.fn().mockResolvedValue({ maxRetries: 5 }), save }}
      />
    );
    const up = (await screen.findByLabelText(
      "Increase Retries after an error"
    )) as HTMLButtonElement;
    expect(up.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Decrease Retries after an error"));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.anything(), { maxRetries: 4 }));
  });

  it("rolls back and reports a failed toggle save", async () => {
    const save = vi.fn().mockRejectedValue(new Error("save failed"));
    render(
      <GenericSettingsSection
        mode="dark"
        category={chats}
        actions={{ load: vi.fn().mockResolvedValue({ designEverywhere: false }), save }}
      />
    );
    const toggle = await screen.findByRole("switch", { name: "Design quality in every chat" });
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("save failed"));
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
  });

  it("maps the one search-engine menu onto its stored keys", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(
      <GenericSettingsSection
        mode="light"
        category={web}
        actions={{
          load: vi.fn().mockResolvedValue({ exaEnabled: true, searchBackend: "duckduckgo" }),
          save
        }}
      />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Search with" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "SearXNG" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(expect.anything(), {
        searchBackend: "searxng",
        exaEnabled: false,
        donsetchSearch: false
      })
    );
    expect(await screen.findByLabelText("Server URL")).toBeDefined();
    expect(document.querySelector("select")).toBeNull();
  });

  it("writes secrets to the credential store, never the settings record", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const onSecret = vi.fn().mockResolvedValue(undefined);
    render(
      <GenericSettingsSection
        mode="light"
        category={web}
        actions={{ load: vi.fn().mockResolvedValue({ exaEnabled: true }), save }}
        onSecret={onSecret}
      />
    );
    const field = await screen.findByLabelText("API key");
    fireEvent.change(field, { target: { value: "k-1" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(onSecret).toHaveBeenCalledWith("exaApiKey", "k-1"));
    expect(save).not.toHaveBeenCalled();
  });

  // General-chat memory is an opt-in; "Remember automatically" stays visible but
  // locked until it is on (GUI rule P4). Projects never show the opt-in.
  it("offers the general chats memory opt-in only in the shared chat space", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const load = vi
      .fn()
      .mockResolvedValue({ autoMemoryEnabled: true, chatSpaceMemoryEnabled: false });
    const { unmount } = render(
      <GenericSettingsSection
        mode="light"
        category={memory}
        actions={{ load, save }}
        facts={{ sharedChatSpace: true }}
      />
    );
    const remember = (await screen.findByRole("switch", {
      name: "Remember automatically"
    })) as HTMLButtonElement;
    expect(remember.disabled).toBe(true);
    expect(screen.getByText(/After a chat, Mokun saves lasting facts/)).toBeDefined();
    fireEvent.click(screen.getByRole("switch", { name: "Use memory in general chats" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(expect.anything(), { chatSpaceMemoryEnabled: true })
    );
    await waitFor(() =>
      expect(
        (screen.getByRole("switch", { name: "Remember automatically" }) as HTMLButtonElement)
          .disabled
      ).toBe(false)
    );
    unmount();

    render(
      <GenericSettingsSection
        mode="light"
        category={memory}
        actions={{ load, save }}
        facts={{ sharedChatSpace: false }}
      />
    );
    const projectRemember = (await screen.findByRole("switch", {
      name: "Remember automatically"
    })) as HTMLButtonElement;
    expect(projectRemember.disabled).toBe(false);
    expect(screen.queryByRole("switch", { name: "Use memory in general chats" })).toBeNull();
  });

  // The same switch speaks for every chat on the app page and for one project in its home, where one
  // note points back to the app page.
  it("words the skills and connectors switches for the app page or for a project", async () => {
    const load = vi.fn().mockResolvedValue({ skillsEnabled: true, mcpEnabled: true });
    for (const [category, all, project] of [
      [skills, "Use skills", "Use skills in this project"],
      [mcp, "Use connectors", "Use connectors in this project"]
    ] as const) {
      for (const sharedChatSpace of [true, false]) {
        const { container, unmount } = render(
          <GenericSettingsSection
            mode="light"
            category={category}
            actions={{ load, save: vi.fn() }}
            facts={{ sharedChatSpace }}
          />
        );
        const [shown, hidden] = sharedChatSpace ? [all, project] : [project, all];
        expect(await within(container).findByRole("switch", { name: shown })).toBeDefined();
        expect(within(container).queryByRole("switch", { name: hidden })).toBeNull();
        unmount();
      }
    }
  });

  it("marks a switch the project decides itself and gives it back to the app", async () => {
    const followApp = vi.fn().mockResolvedValue(undefined);
    const load = vi.fn().mockResolvedValue({ skillsEnabled: false });
    const pane = (keys: string[]) => (
      <GenericSettingsSection
        mode="light"
        category={skills}
        actions={{ load, save: vi.fn() }}
        facts={{ sharedChatSpace: false }}
        own={{ keys: new Set(keys), followApp }}
      />
    );
    const { rerender } = render(pane([]));
    await screen.findByRole("switch", { name: "Use skills in this project" });
    expect(screen.queryByText("Only in this project")).toBeNull();
    rerender(pane(["skillsEnabled"]));
    expect(screen.getByText("Only in this project")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Use the app setting" }));
    expect(followApp).toHaveBeenCalledWith("skillsEnabled");
  });

  it("disables the reranker when either search switch is off and links to Settings", async () => {
    const onNavigate = vi.fn();
    render(
      <GenericSettingsSection
        mode="light"
        category={index}
        actions={{
          load: vi.fn().mockResolvedValue({
            projectKnowledgeEnabled: true,
            semanticMemoryEnabled: false,
            projectRerankerEnabled: false
          }),
          save: vi.fn().mockResolvedValue(undefined)
        }}
        onNavigate={onNavigate}
      />
    );
    const rerank = (await screen.findByRole("switch", {
      name: "Sharper search everywhere"
    })) as HTMLButtonElement;
    expect(rerank.disabled).toBe(true);
    expect(
      (screen.getByRole("switch", { name: "Search documents" }) as HTMLButtonElement).disabled
    ).toBe(false);
    expect(screen.getByText(/Search by meaning is off on this Mac/)).toBeDefined();
    fireEvent.click(screen.getByText("Open settings"));
    expect(onNavigate).toHaveBeenCalledWith("memory");
  });
});
