// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FakeTransport } from "../test/fake-runtime.js";
import { AppRoot } from "./AppRoot.js";
import { emptySessionSnapshot } from "../test/fixtures/agent-state.js";

function transportWithSharedSpace(): FakeTransport {
  const fake = new FakeTransport("shared-space-pages");
  fake.respondOk("listSessions", () => ({ sessions: [] }));
  fake.respondOk("listProjects", () => ({
    projects: [
      { id: "default-chat", name: "Chats", workspaceRoot: "/tmp/chats", isSharedChatSpace: true }
    ],
    designFolders: []
  }));
  fake.respondOk("getSettings", () => ({
    skillsEnabled: true,
    mcpEnabled: true,
    chatSpaceMemoryEnabled: true,
    autoMemoryEnabled: true,
    projectKnowledgeEnabled: true,
    semanticMemoryEnabled: true
  }));
  fake.respondOk("listSkills", () => ({
    skills: [{ id: "review", name: "Review", description: "Reviews diffs" }]
  }));
  fake.respondOk("listMcpServers", () => ({ servers: [] }));
  fake.respondOk("listMemories", () => ({ memories: [] }));
  fake.respondOk("getMemoryStats", () => ({ total: 0 }));
  fake.respondOk("getProjectKnowledgeStatus", () => ({ success: false }));
  return fake;
}

/** The app group's entry for each pane, the first of its name in the Settings window. */
const PANE_LABELS = {
  skills: "Skills",
  mcp: "Connectors",
  memory: "Memory & search",
  dataImport: "Import data",
  general: "General",
  chats: "Chats & attachments",
  webSearch: "Web & browser",
  backup: "Backup",
  advanced: "Advanced"
} as const;

/** Opens Settings through the footer gear and the app group's page for `pane`. */
async function openSettingsOn(
  pane: keyof typeof PANE_LABELS,
  tab: "Chat" | "Code" = "Chat"
): Promise<{ dialog: HTMLElement; transport: FakeTransport }> {
  Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
  const transport = transportWithSharedSpace();
  render(
    <AppRoot
      transport={transport}
      workspaceRoot={tab === "Chat" ? "/tmp/chats" : "/tmp/mokun-project"}
      workspaceName="Atlas"
    />
  );
  await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
  const switchTab = await screen.findByRole("radio", { name: new RegExp(`^${tab}`) });
  fireEvent.click(switchTab);
  act(() => transport.emit("state", emptySessionSnapshot("s1")));
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  const dialog = await screen.findByRole("dialog", { name: "Settings" });
  fireEvent.click(within(dialog).getAllByRole("button", { name: PANE_LABELS[pane] })[0]!);
  return { dialog, transport };
}

/** The `scope` the runtime was asked for, per call of `method`. */
function scopesOf(transport: FakeTransport, method: string): unknown[] {
  return transport
    .methodsCalled(method)
    .map((call) => (call.params as { scope?: unknown } | undefined)?.scope);
}

describe("the pages of the Settings window that are not about one project", () => {
  it("speak for every chat on Skills, with a project open behind the window", async () => {
    const { dialog, transport } = await openSettingsOn("skills");
    expect(await within(dialog).findByRole("switch", { name: "Use skills" })).toBeTruthy();
    expect(within(dialog).queryByText("Use skills in this project")).toBeNull();
    expect(await within(dialog).findByText("Review")).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "Skills" })).toBeTruthy();
    expect(scopesOf(transport, "listSkills")).toContain("global");
    expect(scopesOf(transport, "getSettings")).toContain("global");
  });

  it("show the ready-made connectors before the user's own on Connectors", async () => {
    const { dialog, transport } = await openSettingsOn("mcp");
    expect(await within(dialog).findByRole("switch", { name: "Use connectors" })).toBeTruthy();
    expect(within(dialog).queryByText("Use connectors in this project")).toBeNull();
    expect(within(dialog).getByRole("heading", { name: "Connectors" })).toBeTruthy();
    await waitFor(() => expect(within(dialog).getByText("No custom connectors yet")).toBeTruthy());
    expect(scopesOf(transport, "listMcpServers")).toContain("global");
  });

  it("answer the same on the Code tab: Skills and Connectors are the app's", async () => {
    const skills = await openSettingsOn("skills", "Code");
    expect(await within(skills.dialog).findByRole("switch", { name: "Use skills" })).toBeTruthy();
    expect(within(skills.dialog).queryByText("Skills from Settings also apply here.")).toBeNull();
    expect(await within(skills.dialog).findByText("Review")).toBeTruthy();
    expect(scopesOf(skills.transport, "listSkills")).toContain("global");
  });

  it("stack memory above the document index on Memory & search", async () => {
    const { dialog } = await openSettingsOn("memory");
    const memory = await within(dialog).findByRole("switch", {
      name: "Use memory in general chats"
    });
    const search = await within(dialog).findByRole("switch", { name: "Search documents" });
    expect(memory.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(dialog).getByRole("switch", { name: "Remember automatically" })).toBeTruthy();
  });

  it("open Memory & search with the app-wide on-device models, on the Code tab too", async () => {
    const chat = await openSettingsOn("memory");
    const semantic = await within(chat.dialog).findByRole("switch", { name: "Search by meaning" });
    const memory = await within(chat.dialog).findByRole("switch", {
      name: "Use memory in general chats"
    });
    expect(
      semantic.compareDocumentPosition(memory) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    cleanup();
    const code = await openSettingsOn("memory", "Code");
    expect(
      await within(code.dialog).findByRole("switch", { name: "Search by meaning" })
    ).toBeTruthy();
    expect(within(code.dialog).getByText("A code project keeps its own memory.")).toBeTruthy();
  });

  it("start an import on Import data, and no longer on Memory & search", async () => {
    const { dialog } = await openSettingsOn("dataImport");
    expect(await within(dialog).findByRole("button", { name: "Import…" })).toBeTruthy();
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Memory & search" })[0]!);
    await within(dialog).findByRole("switch", { name: "Use memory in general chats" });
    expect(within(dialog).queryByRole("button", { name: "Import…" })).toBeNull();
  });

  it("lead from Import data on the Code tab to the Chat tab, with Settings still open", async () => {
    const { dialog } = await openSettingsOn("dataImport", "Code");
    expect(
      await within(dialog).findByText("Imported chats and projects go to the Chat tab.")
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Switch to the Chat tab" }));
    await waitFor(() =>
      expect(
        within(dialog).queryByText("Imported chats and projects go to the Chat tab.")
      ).toBeNull()
    );
    expect(dialog.isConnected).toBe(true);
  });

  it("send Memory & search on the Code tab to the open code project's memory", async () => {
    const { dialog } = await openSettingsOn("memory", "Code");
    expect(await within(dialog).findByText("A code project keeps its own memory.")).toBeTruthy();
    // The note says it once: no page subtitle above it.
    expect(within(dialog).queryByText(/What Mokun remembers across your general chats/)).toBeNull();
    expect(
      within(dialog).queryByRole("switch", { name: "Use memory in general chats" })
    ).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Open project memory" }));
    // The code workspace's home takes over from the dialog.
    await waitFor(() => expect(dialog.isConnected).toBe(false));
  });
});

describe("the pages that took over settings from Appearance, Chats, Privacy and Advanced", () => {
  it("hold language, notifications and the welcome replay on General", async () => {
    const { dialog } = await openSettingsOn("general");
    expect(await within(dialog).findByRole("heading", { name: "General" })).toBeTruthy();
    expect(within(dialog).getByText("Language")).toBeTruthy();
    expect(within(dialog).getByRole("radiogroup", { name: "Notifications" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Show welcome again" })).toBeTruthy();
  });

  it("leave Chats & attachments without notifications and login", async () => {
    const { dialog } = await openSettingsOn("chats");
    expect(await within(dialog).findByText("Largest image")).toBeTruthy();
    expect(within(dialog).queryByRole("radiogroup", { name: "Notifications" })).toBeNull();
    expect(within(dialog).queryByText("Open Mokun at login")).toBeNull();
  });

  it("hold the bundled browser and the place lookup on Web & browser", async () => {
    const { dialog } = await openSettingsOn("webSearch");
    expect(await within(dialog).findByText("Bundled browser")).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "Maps" })).toBeTruthy();
    expect(within(dialog).getByRole("switch", { name: "Look up places online" })).toBeTruthy();
  });

  it("put the settings file on Backup and the project index and context on Advanced", async () => {
    const backup = await openSettingsOn("backup");
    expect(await within(backup.dialog).findByText("Settings file")).toBeTruthy();
    expect(within(backup.dialog).queryByText("Project index")).toBeNull();
    cleanup();
    const advanced = await openSettingsOn("advanced");
    expect(await within(advanced.dialog).findByText("Context size")).toBeTruthy();
    expect(within(advanced.dialog).getByText("Project index")).toBeTruthy();
    expect(within(advanced.dialog).queryByText("Settings file")).toBeNull();
    expect(within(advanced.dialog).queryByText("Terse answers")).toBeNull();
  });
});
