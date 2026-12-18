// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FakeTransport } from "../test/fake-runtime.js";
import { AppRoot } from "./AppRoot.js";
import { emptySessionSnapshot } from "../test/fixtures/agent-state.js";

function codeTransport(origin: "global" | "project"): FakeTransport {
  const fake = new FakeTransport("code-project-override");
  fake.respondOk("listSessions", () => ({ sessions: [] }));
  fake.respondOk("listProjects", () => ({ projects: [], designFolders: [] }));
  fake.respondOk("getSettings", () => ({ skillsEnabled: false, mcpEnabled: true }));
  fake.respondOk("listSkills", () => ({
    skills: [{ id: "review", name: "Review", description: "Reviews diffs" }],
    switches: {
      skillsEnabled: { value: false, origin },
      mcpEnabled: { value: true, origin: "global" }
    }
  }));
  fake.respondOk("updateSettings", () => ({}));
  fake.respondOk("listMcpServers", () => ({ servers: [] }));
  fake.respondOk("listMemories", () => ({ memories: [] }));
  fake.respondOk("getMemoryStats", () => ({ total: 0 }));
  fake.respondOk("getProjectKnowledgeStatus", () => ({ success: false }));
  return fake;
}

async function openCodeProjectSkills(
  origin: "global" | "project"
): Promise<{ dialog: HTMLElement; transport: FakeTransport }> {
  Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
  const transport = codeTransport(origin);
  render(
    <AppRoot transport={transport} workspaceRoot="/tmp/mokun-project" workspaceName="Atlas" />
  );
  await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
  fireEvent.click(await screen.findByRole("radio", { name: /^Code/ }));
  act(() => transport.emit("state", emptySessionSnapshot("s1")));
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  const dialog = await screen.findByRole("dialog", { name: "Settings" });
  // The code tab has no project group: a project hit carries the pane to the workspace's home.
  fireEvent.change(within(dialog).getByLabelText("Search settings"), {
    target: { value: "skills" }
  });
  fireEvent.click(await within(dialog).findByText(/This project › Skills/));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull());
  const home = document.body;
  return { dialog: home, transport };
}

const scopesOf = (transport: FakeTransport, method: string): unknown[] =>
  transport
    .methodsCalled(method)
    .map((call) => (call.params as { scope?: unknown } | undefined)?.scope);

describe("the Skills pane of the open code project", () => {
  it("names the project scope without a root and shows its own override", async () => {
    const { dialog, transport } = await openCodeProjectSkills("project");
    expect(await within(dialog).findByText("This project uses its own setting.")).toBeTruthy();
    for (const call of transport.methodsCalled("listSkills")) {
      expect(
        (call.params as { workspaceRoot?: unknown } | undefined)?.workspaceRoot
      ).toBeUndefined();
    }
  });

  it("drops the override with clearOverrides on Use the app setting", async () => {
    const { dialog, transport } = await openCodeProjectSkills("project");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Use the app setting" }));
    await waitFor(() =>
      expect(
        transport
          .methodsCalled("updateSettings")
          .some(
            (call) =>
              JSON.stringify((call.params as { clearOverrides?: unknown }).clearOverrides) ===
              JSON.stringify(["skillsEnabled"])
          )
      ).toBe(true)
    );
  });

  it("shows no note while the project follows the app, and a flip stores an override", async () => {
    const { dialog, transport } = await openCodeProjectSkills("global");
    const toggle = await within(dialog).findByRole("switch", {
      name: "Use skills in this project"
    });
    expect(within(dialog).queryByText("This project uses its own setting.")).toBeNull();
    fireEvent.click(toggle);
    await waitFor(() => expect(scopesOf(transport, "updateSettings")).toContain("project"));
  });

  it("dims the list and takes no input while the master switch is off", async () => {
    const { dialog } = await openCodeProjectSkills("global");
    await within(dialog).findAllByText("Review");
    const gated = dialog.querySelector<HTMLElement>('[aria-disabled="true"]');
    expect(gated?.textContent).toContain("Review");
    expect(gated?.hasAttribute("inert")).toBe(true);
  });
});
