// @vitest-environment jsdom
import { useState, type JSX } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { INITIAL_CHAT_STREAM_STATE } from "../application/chat-stream-reducer.js";
import type { ChatStoreView } from "../application/chat-store.js";
import { assertAccessible, auditAccessibility, liveRegions } from "../test/a11y-assertions.js";
import { AlertDialog } from "../ui/primitives/AlertDialog.js";
import { ChatView } from "./chat/ChatView.js";
import { Composer } from "./chat/Composer.js";
import { composerPrompts } from "./interactions/ComposerPromptCards.js";
import { PermissionInlineBar } from "./interactions/PermissionInlineBar.js";
import { UserInputInlineBar } from "./interactions/UserInputInlineBar.js";
import { AppearanceSettings } from "./settings/AppearanceSettings.js";
import { SettingsView } from "./settings/SettingsView.js";
import { customizePanes } from "../application/shell-modal.js";
import { SessionList } from "./sessions/SessionList.js";
import { alwaysOption, pendingPermissionFixture } from "../test/fixtures/permission-view.js";

afterEach(cleanup);

const noop = (): void => {};
const chatCommands = {
  composerReady: true,
  onSend: async () => ({ ok: true as const, queued: false }),
  onCancel: async (): Promise<void> => {},
  queueActions: {
    remove: async (): Promise<void> => {},
    edit: async (): Promise<boolean> => true,
    hold: () => () => {},
    steer: async (): Promise<{ success: boolean }> => ({ success: true })
  },
  attachments: [],
  attachmentActions: {
    attachFiles: noop,
    reject: noop,
    retry: noop,
    remove: noop,
    adoptAdmitted: () => ({ ok: true as const })
  },
  onDismissError: noop
};

function chatView(overrides: Partial<ChatStoreView> = {}): ChatStoreView {
  return {
    stream: INITIAL_CHAT_STREAM_STATE,
    focusedSessionId: "s1",
    sessionActivity: {},
    archived: null,
    detailsVersion: 0,
    composerQueue: [],
    approvalMode: "accept-edits",
    incognito: false,
    connection: "ready",
    connectionFailure: null,
    runtimeAttached: false,
    models: {
      activeModel: "test-model",
      activeProvider: null,
      chatThinkingMode: null,
      chatThinkingEffective: null,
      availableModels: ["test-model"]
    },
    pendingPermission: null,
    pendingUserInput: null,
    lastRuntimeError: null,
    sessionListRevision: 0,
    ...overrides
  };
}

const permission = pendingPermissionFixture({
  presentation: {
    preview: "npm test",
    why: "Asked because the command reuses text from web pages.",
    alwaysOptions: [alwaysOption("prefix", "npm test")]
  }
});

function dockPrompts(): ReturnType<typeof composerPrompts> {
  return composerPrompts({
    mode: "light",
    permission,
    userInput: null,
    busy: false,
    error: null,
    onAllow: noop,
    onAllowAlways: noop,
    onDeny: noop,
    onSubmitAnswer: noop,
    onBackAnswer: () => {},
    onCancelInput: noop
  });
}

describe("accessibility audit of the main views", () => {
  it("chat with a transcript and the composer", () => {
    const messages = [
      { id: "u1", order: 1, createdAt: 0, role: "user", text: "Where is auth?" },
      { id: "a1", order: 2, createdAt: 1, role: "assistant", text: "In src/auth.ts." }
    ];
    render(
      <ChatView
        mode="light"
        view={chatView({ stream: { ...INITIAL_CHAT_STREAM_STATE, messages } })}
        {...chatCommands}
      />
    );
    assertAccessible(document.body, "chat");
    expect(screen.getByLabelText("Message")).toBeDefined();
  });

  it("empty chat state in dark mode", () => {
    render(<ChatView mode="dark" view={chatView()} {...chatCommands} />);
    assertAccessible(document.body, "chat-empty");
  });

  it("permission prompt in the composer dock", () => {
    render(
      <Composer
        mode="light"
        ready
        generating
        onSend={async () => ({ ok: true, queued: false })}
        onCancel={async () => {}}
        prompts={dockPrompts()}
      />
    );
    assertAccessible(document.body, "permission");
  });

  it("permission and question bars stand alone", () => {
    render(
      <>
        <PermissionInlineBar
          mode="dark"
          prompt={permission}
          busy={false}
          error="Could not reach the runtime"
          onAllow={noop}
          onAllowAlways={noop}
          onDeny={noop}
        />
        <UserInputInlineBar
          mode="dark"
          prompt={{
            id: "q1",
            kind: "choice",
            question: "Pick one",
            options: [{ id: "o1", label: "One", description: "First" }],
            allowFreeform: true,
            stepLabel: "1/2"
          }}
          busy={false}
          error={null}
          onSubmit={noop}
          onBack={() => {}}
          onCancel={noop}
        />
      </>
    );
    assertAccessible(document.body, "prompts");
  });

  it("settings shell and a pane", () => {
    render(
      <SettingsView
        mode="light"
        categories={[
          { id: "appearance", label: "Appearance", glyph: "paint-brush-broad", searchTerms: [] },
          { id: "backup", label: "Backup", glyph: "archive", searchTerms: [] }
        ]}
        landing={{ destination: { kind: "app", category: "appearance" } }}
        onLand={noop}
        query=""
        onQueryChange={noop}
        project={{ name: "Atlas", panes: customizePanes("design"), content: {} }}
        sections={{
          appearance: (
            <AppearanceSettings
              mode="light"
              themePreference="system"
              onSelectTheme={noop}
              settingsActions={{ load: async () => ({}), save: async () => {} }}
            />
          ),
          backup: <div />
        }}
        onClose={noop}
      />
    );
    assertAccessible(document.body, "settings");
  });

  it("sidebar session list", () => {
    render(
      <SessionList
        mode="light"
        sessions={[
          { id: "a", title: "Alpha", updatedAt: 2 },
          { id: "c", title: null, updatedAt: 0 }
        ]}
        selectedSessionId="a"
        onSelectSession={noop}
        onRenameSession={noop}
        onDeleteSession={noop}
        onCreateSession={noop}
      />
    );
    assertAccessible(document.body, "sidebar");
  });
});

describe("keyboard and announcements", () => {
  it("a dialog traps Tab, closes on Escape and returns focus to its trigger", () => {
    function Host(): JSX.Element {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          {open ? (
            <AlertDialog
              mode="light"
              title="Delete chat?"
              actions={[
                { label: "Cancel", role: "cancel", onSelect: () => setOpen(false) },
                {
                  label: "Delete",
                  role: "destructive",
                  actionId: "session.delete",
                  onSelect: () => setOpen(false)
                }
              ]}
              onDismiss={() => setOpen(false)}
            />
          ) : null}
        </>
      );
    }
    render(<Host />);
    const trigger = screen.getByRole("button", { name: "Open" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole("alertdialog");
    assertAccessible(document.body, "dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    const buttons = screen.getAllByRole("button").filter((b) => dialog.contains(b));
    buttons[buttons.length - 1]?.focus();
    fireEvent.keyDown(document.activeElement ?? dialog, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("a permission request lands in a polite live region of the dock", () => {
    render(
      <Composer
        mode="light"
        ready
        generating
        onSend={async () => ({ ok: true, queued: false })}
        onCancel={async () => {}}
        prompts={dockPrompts()}
      />
    );
    const announced = liveRegions(document.body);
    expect(
      announced.some((r) => r.politeness === "polite" && r.text.includes("Asked because"))
    ).toBe(true);
  });

  it("the audit itself flags unnamed controls, bad roles and hidden focusables", () => {
    document.body.innerHTML = `
      <button></button>
      <div role="tabbbb"></div>
      <div aria-hidden="true"><button>Hidden</button></div>
      <img src="x.png">
      <button tabindex="3">Jump</button>`;
    const issues = auditAccessibility(document.body, "probe").join("\n");
    expect(issues).toContain("unnamed control button");
    expect(issues).toContain('unknown role "tabbbb"');
    expect(issues).toContain("focusable button inside aria-hidden");
    expect(issues).toContain("img without alt");
    expect(issues).toContain("positive tabindex");
  });
});
