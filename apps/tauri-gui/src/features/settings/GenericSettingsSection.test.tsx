// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { GenericSettingsSection } from "./GenericSettingsSection.js";
import { findSettingsSchema } from "./settings-schema.js";

const advanced = findSettingsSchema("advanced");
const security = findSettingsSchema("security");
const web = findSettingsSchema("webSearch");
const subAgents = findSettingsSchema("subAgents");
const memory = findSettingsSchema("memory");
const chats = findSettingsSchema("chats");
const index = findSettingsSchema("index");
const skills = findSettingsSchema("skills");
const mcp = findSettingsSchema("mcp");
if (!skills || !mcp) throw new Error("settings schema missing");
if (!chats || !advanced || !security || !web || !subAgents || !memory || !index) {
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
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ toonOutput: "on" }))
    );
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
      expect(save).toHaveBeenCalledWith({ designEverywhere: true, browserDeveloperMode: true })
    );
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
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ maxRetries: 4 }))
    );
  });

  it("rolls back and reports a failed toggle-card save", async () => {
    const save = vi.fn().mockRejectedValue(new Error("save failed"));
    render(
      <GenericSettingsSection
        mode="dark"
        category={security}
        actions={{ load: vi.fn().mockResolvedValue({ shellAutoApprove: false }), save }}
      />
    );
    const toggle = await screen.findByRole("switch", { name: "Run every command without asking" });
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
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ searchBackend: "searxng", exaEnabled: false })
      )
    );
    expect(await screen.findByLabelText("Server URL")).toBeDefined();
    expect(document.querySelector("select")).toBeNull();
  });

  it("renders the enforced sandbox mode read-only when the floor is pinned", async () => {
    render(
      <GenericSettingsSection
        mode="light"
        category={security}
        actions={{ load: vi.fn().mockResolvedValue({ shellOsSandboxMode: "off" }), save: vi.fn() }}
        sandboxRequired
      />
    );
    const badge = await screen.findByTitle("OS sandbox is enforced (require) in the desktop app");
    expect(badge.textContent).toContain("Always");
    expect(screen.queryByRole("button", { name: "Sandbox" })).toBeNull();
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

  it("dims a section while its condition holds and feeds render-function slots", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(
      <GenericSettingsSection
        mode="light"
        category={subAgents}
        actions={{ load: vi.fn().mockResolvedValue({ subAgentsEnabled: false }), save }}
        slots={{
          subAgentRole: ({ settings, update }) => (
            <button type="button" onClick={() => update({ subAgentModel: "small" })}>
              {`role:${String(settings.subAgentsEnabled)}`}
            </button>
          )
        }}
      />
    );
    const slot = await screen.findByText("role:false");
    expect(slot.closest("[aria-disabled='true']")).not.toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Let the agent start sub-agents" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ subAgentsEnabled: true }))
    );
    expect(screen.getByText("role:true").closest("[aria-disabled='true']")).toBeNull();
    fireEvent.click(screen.getByText("role:true"));
    await waitFor(() =>
      expect(save).toHaveBeenLastCalledWith(
        expect.objectContaining({ subAgentsEnabled: true, subAgentModel: "small" })
      )
    );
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
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ chatSpaceMemoryEnabled: true }))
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
    for (const [category, all, project, target, link] of [
      [skills, "Use skills", "Use skills in this project", "skills", "Open Skills"],
      [mcp, "Use connectors", "Use connectors in this project", "connectors", "Open Connectors"]
    ] as const) {
      const onNavigate = vi.fn();
      const { container, unmount } = render(
        <GenericSettingsSection
          mode="light"
          category={category}
          actions={{ load, save: vi.fn() }}
          onNavigate={onNavigate}
          facts={{ sharedChatSpace: true }}
        />
      );
      const app = within(container);
      expect(await app.findByRole("switch", { name: all })).toBeDefined();
      expect(app.queryByRole("switch", { name: project })).toBeNull();
      expect(app.queryByText(link)).toBeNull();
      unmount();

      const inProject = render(
        <GenericSettingsSection
          mode="light"
          category={category}
          actions={{ load, save: vi.fn() }}
          onNavigate={onNavigate}
          facts={{ sharedChatSpace: false }}
        />
      );
      const home = within(inProject.container);
      expect(await home.findByRole("switch", { name: project })).toBeDefined();
      expect(home.queryByRole("switch", { name: all })).toBeNull();
      expect(home.getAllByText(/for every chat also apply here\./)).toHaveLength(1);
      fireEvent.click(home.getByText(link));
      expect(onNavigate).toHaveBeenCalledWith(target);
      inProject.unmount();
    }
  });

  // Say it once: a project shows the pointer to the app page, or — once it has its own value — the way back.
  it("shows one note per project: the app pointer, or the project's own setting", async () => {
    const load = vi.fn().mockResolvedValue({ skillsEnabled: true, mcpEnabled: true });
    for (const [category, fact, text] of [
      [skills, "skillsOverridden", "Skills for every chat also apply here."],
      [mcp, "mcpOverridden", "Connectors for every chat also apply here."]
    ] as const) {
      const follows = render(
        <GenericSettingsSection
          mode="light"
          category={category}
          actions={{ load, save: vi.fn() }}
          onNavigate={vi.fn()}
          slots={{ overrideNote: <p>own</p> }}
          facts={{ sharedChatSpace: false, [fact]: false }}
        />
      );
      expect(await within(follows.container).findByText(text)).toBeDefined();
      expect(within(follows.container).queryByText("own")).toBeNull();
      follows.unmount();
      const own = render(
        <GenericSettingsSection
          mode="light"
          category={category}
          actions={{ load, save: vi.fn() }}
          onNavigate={vi.fn()}
          slots={{ overrideNote: <p>own</p> }}
          facts={{ sharedChatSpace: false, [fact]: true }}
        />
      );
      expect(await within(own.container).findByText("own")).toBeDefined();
      expect(within(own.container).queryByText(text)).toBeNull();
      own.unmount();
    }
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
