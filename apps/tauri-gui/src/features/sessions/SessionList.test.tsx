// @vitest-environment jsdom
import { activityFixture } from "../../test/fixtures/session-activity.js";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { DiscardOptions, DiscardOutcome } from "../../domain/session-worktree.js";
import { uiText } from "../../i18n/ui-text.js";
import { SessionList, type SessionListProps } from "./SessionList.js";

function props(overrides: Partial<SessionListProps> = {}): SessionListProps {
  return {
    mode: "light",
    sessions: [
      { id: "a", title: "Alpha", updatedAt: 2 },
      { id: "b", title: "Beta", updatedAt: 1 },
      { id: "c", title: null, updatedAt: 0 }
    ],
    selectedSessionId: "a",
    onSelectSession: () => {},
    onRenameSession: () => {},
    onDeleteSession: () => {},
    ...overrides
  };
}

describe("SessionList", () => {
  it("selects rows and marks the selected one", () => {
    const onSelect = vi.fn();
    render(<SessionList {...props({ onSelectSession: onSelect })} />);
    fireEvent.click(screen.getByRole("button", { name: /^Beta,/ }));
    expect(onSelect).toHaveBeenCalledWith("b");
    expect(screen.getByRole("button", { name: /^Alpha,/ }).getAttribute("aria-current")).toBe(
      "true"
    );
    expect(screen.getByText("Untitled chat")).toBeDefined();
  });

  it("renders the New chat action row", () => {
    const onCreate = vi.fn();
    render(<SessionList {...props({ onCreateSession: onCreate })} />);
    fireEvent.click(screen.getByLabelText("New chat"));
    expect(onCreate).toHaveBeenCalled();
  });

  it("renders Library below New chat and marks the page on screen", () => {
    const onOpenLibrary = vi.fn();
    const destinations = { current: null, onOpenLibrary };
    const { rerender } = render(
      <SessionList {...props({ onCreateSession: () => {}, destinations })} />
    );
    const library = screen.getByRole("button", { name: "Library" });
    // Order: New chat, Library — before the chat rows.
    const follows = (a: HTMLElement, b: HTMLElement): boolean =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(screen.getByLabelText("New chat"), library)).toBe(true);
    expect(follows(library, screen.getByRole("button", { name: /^Alpha,/ }))).toBe(true);
    expect(library.getAttribute("aria-current")).toBeNull();
    fireEvent.click(library);
    expect(onOpenLibrary).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /^Alpha,/ }).getAttribute("aria-current")).toBe(
      "true"
    );
    rerender(
      <SessionList
        {...props({
          onCreateSession: () => {},
          destinations: { ...destinations, current: "library" }
        })}
      />
    );
    expect(screen.getByRole("button", { name: "Library" }).getAttribute("aria-current")).toBe(
      "page"
    );
    // A page on screen: no chat row reads as selected.
    expect(screen.getByRole("button", { name: /^Alpha,/ }).getAttribute("aria-current")).toBeNull();
  });

  it("has no inline filter field: searching is the Search row's job", () => {
    const onOpen = vi.fn();
    render(<SessionList {...props({ onSearch: onOpen, onCreateSession: () => {} })} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    const search = screen.getByRole("button", { name: /^Search/ });
    expect(search.textContent).not.toContain("⌘");
    fireEvent.click(search);
    expect(onOpen).toHaveBeenCalledTimes(1);
    // New chat, Search, then the chats.
    const follows = (a: HTMLElement, b: HTMLElement): boolean =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(screen.getByLabelText("New chat"), search)).toBe(true);
    expect(follows(search, screen.getByRole("button", { name: /^Alpha,/ }))).toBe(true);
  });

  it("shows no shortcut label on the New chat row", () => {
    render(<SessionList {...props({ onCreateSession: () => {} })} />);
    expect(screen.getByLabelText("New chat").textContent).not.toContain("⌘");
  });

  it("adds the incognito ghost to the New chat row without taking over the row's click", () => {
    const onCreateSession = vi.fn();
    const onCreateIncognitoSession = vi.fn();
    render(<SessionList {...props({ onCreateSession, onCreateIncognitoSession })} />);
    fireEvent.click(screen.getByLabelText("New incognito chat"));
    expect(onCreateIncognitoSession).toHaveBeenCalledTimes(1);
    expect(onCreateSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("New chat"));
    expect(onCreateSession).toHaveBeenCalledTimes(1);
  });

  it("offers no incognito ghost where incognito does not exist", () => {
    render(<SessionList {...props({ onCreateSession: () => {} })} />);
    expect(screen.queryByLabelText("New incognito chat")).toBeNull();
  });

  it("lists the chats as one unlabelled run: pinned first, the given order after, a trailing pin", () => {
    const now = new Date();
    const at = (daysBack: number): number =>
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack, 12).getTime();
    render(
      <SessionList
        {...props({
          sessions: [
            { id: "t", title: "Fresh", updatedAt: Date.now() },
            { id: "p", title: "Pinned one", updatedAt: at(40), pinnedAt: 5 },
            { id: "y", title: "Yday", updatedAt: at(1) },
            { id: "o", title: "Ancient", updatedAt: at(30) }
          ]
        })}
      />
    );
    expect(screen.queryAllByRole("heading")).toHaveLength(0);
    expect(screen.queryByText("Today")).toBeNull();
    expect(screen.queryByText("Yesterday")).toBeNull();
    const titles = screen
      .getAllByRole("button", { name: /, / })
      .map((b) => b.getAttribute("aria-label")?.split(", ")[0]);
    expect(titles).toEqual(["Pinned one", "Fresh", "Yday", "Ancient"]);
    const pinned = screen.getByRole("button", { name: /^Pinned one/ });
    expect(within(pinned).getByRole("img", { name: "Pinned" })).toBeDefined();
  });

  it("gives a chat row one tooltip: its title and the full date of its last activity", () => {
    render(
      <SessionList
        {...props({
          sessions: [{ id: "a", title: "Alpha", updatedAt: Date.UTC(2026, 4, 14, 12) }]
        })}
      />
    );
    const tip = screen.getByRole("button", { name: /^Alpha/ }).getAttribute("title") ?? "";
    expect(tip.split("\n")[0]).toBe("Alpha");
    expect(tip.split("\n")[1]).toMatch(/2026/);
  });

  it("renders a chat as one line: title and status, no date or count", () => {
    render(
      <SessionList
        {...props({
          sessions: [
            { id: "d", title: "Fresh", updatedAt: Date.now(), messageCount: 12, gitBranch: "main" }
          ]
        })}
      />
    );
    const row = screen.getByRole("button", { name: /^Fresh,/ });
    expect(row.textContent).toBe("Fresh");
  });

  it("never ends a row with the chat's git branch, in any tab", () => {
    const sessions = [{ id: "d", title: "Fresh", updatedAt: 1, gitBranch: "mokun/x" }];
    render(<SessionList {...props({ sessions })} />);
    expect(screen.queryByText("mokun/x")).toBeNull();
  });

  const archivedSessions = [
    { id: "a", title: "Alpha", updatedAt: 3 },
    { id: "x", title: "Old", updatedAt: 2, archivedAt: 5 },
    { id: "y", title: "Older", updatedAt: 1, archivedAt: 4 }
  ];

  it("shows the Archive row with the archived-chat count only when the project has archived chats", () => {
    const onOpenArchive = vi.fn();
    const { rerender } = render(<SessionList {...props({ onOpenArchive })} />);
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
    rerender(<SessionList {...props({ onOpenArchive, sessions: archivedSessions })} />);
    expect(screen.getByRole("button", { name: "Archive" }).textContent).toContain("2");
  });

  it("keeps the Archive row while the Archive page is open, even with nothing archived", () => {
    const onOpenArchive = vi.fn();
    render(<SessionList {...props({ onOpenArchive, destinations: { current: "archive" } })} />);
    const row = screen.getByRole("button", { name: "Archive" });
    expect(row.textContent?.replace(/\D/g, "")).toBe("");
    expect(row.getAttribute("aria-current")).toBe("page");
  });

  it("ends the list with the Archive row, in every tab that passes the opener", () => {
    const onOpenArchive = vi.fn();
    const { rerender } = render(
      <SessionList {...props({ onOpenArchive, sessions: archivedSessions })} />
    );
    const row = screen.getByRole("button", { name: "Archive" });
    const lastChat = screen.getByRole("button", { name: /^Alpha,/ });
    expect((lastChat.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(
      true
    );
    fireEvent.click(row);
    expect(onOpenArchive).toHaveBeenCalledTimes(1);
    // The page on screen reads as selected.
    rerender(
      <SessionList
        {...props({
          onOpenArchive,
          sessions: archivedSessions,
          destinations: { current: "archive" }
        })}
      />
    );
    expect(screen.getByRole("button", { name: "Archive" }).getAttribute("aria-current")).toBe(
      "page"
    );
    rerender(<SessionList {...props({ sessions: archivedSessions })} />);
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
  });

  function openMenu(title: string): void {
    const row = screen.getByRole("button", { name: new RegExp(`^${title},`) });
    fireEvent.contextMenu(row, { clientX: 40, clientY: 60 });
  }

  it("keeps archived chats off the list and offers Undo after archiving one", async () => {
    const onArchive = vi.fn(async () => true);
    const onPin = vi.fn();
    render(
      <SessionList
        {...props({
          sessions: [
            { id: "p", title: "Pinned", updatedAt: 1, pinnedAt: 5 },
            { id: "a", title: "Alpha", updatedAt: 2 },
            { id: "z", title: "Zeta", updatedAt: 9, archivedAt: 7 }
          ],
          onArchiveSession: onArchive,
          onPinSession: onPin
        })}
      />
    );
    expect(screen.queryByText("Zeta")).toBeNull();
    expect(screen.queryByRole("button", { name: "Show archived chats" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Pinned/ })).toBeDefined();

    openMenu("Alpha");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Pin/ }));
    expect(onPin).toHaveBeenCalledWith("a", true);

    openMenu("Alpha");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Archive/ }));
    expect(onArchive).toHaveBeenCalledWith("a", true);
    const line = await screen.findByRole("status");
    expect(line.textContent).toContain("“Alpha” archived");
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    expect(onArchive).toHaveBeenLastCalledWith("a", false);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("offers Make an automation from this chat on the open chat's row only", () => {
    const onMakeAgent = vi.fn();
    render(<SessionList {...props({ onMakeAgentSession: onMakeAgent })} />);
    openMenu("Beta");
    expect(screen.queryByRole("menuitem", { name: /Make an automation/ })).toBeNull();
    fireEvent.keyDown(screen.getByRole("menu", { name: "Session actions" }), { key: "Escape" });
    openMenu("Alpha");
    fireEvent.click(screen.getByRole("menuitem", { name: /Make an automation from this chat/ }));
    expect(onMakeAgent).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
  });

  it("marks a run chat with a bolt and shows what needs the user as the status mark", () => {
    render(
      <SessionList
        {...props({
          sessions: [
            {
              id: "r",
              title: "Morning overview",
              updatedAt: 3,
              origin: { agent: "morning", trigger: "mention" }
            },
            {
              id: "w",
              title: "Waiting run",
              updatedAt: 2,
              origin: { agent: "x", trigger: "schedule" }
            },
            { id: "a", title: "Alpha", updatedAt: 1 }
          ],
          activity: {
            w: {
              status: "waiting_permission",
              generating: false,
              phase: "idle",
              pendingPermission: true,
              pendingUserInput: false,
              error: null
            }
          }
        })}
      />
    );
    const run = screen.getByRole("button", { name: /^Morning overview,/ });
    expect(run.querySelector('[aria-label="Automation run"]')).not.toBeNull();
    const waiting = screen.getByRole("button", { name: /^Waiting run,/ });
    expect(waiting.querySelector("[data-status]")?.getAttribute("data-status")).toBe(
      "needsApproval"
    );
    // The run note follows the title: how it started, or what needs the user.
    expect(run.textContent).toContain("Started with @");
    expect(waiting.textContent).toContain("Paused");
    const plain = screen.getByRole("button", { name: /^Alpha,/ });
    expect(plain.querySelector('[aria-label="Automation run"]')).toBeNull();
  });

  it("renames inline via the context menu and Enter", () => {
    const onRename = vi.fn();
    render(<SessionList {...props({ onRenameSession: onRename })} />);
    openMenu("Beta");
    fireEvent.click(screen.getByRole("menuitem", { name: /Rename/ }));
    const editor = screen.getByLabelText("Session title") as HTMLInputElement;
    expect(editor.value).toBe("Beta");
    fireEvent.change(editor, { target: { value: "Beta 2" } });
    fireEvent.keyDown(editor, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("b", "Beta 2");
  });

  it("cancels rename on Escape and starts it with F2", () => {
    const onRename = vi.fn();
    render(<SessionList {...props({ onRenameSession: onRename })} />);
    fireEvent.keyDown(screen.getByRole("button", { name: /^Alpha,/ }), { key: "F2" });
    fireEvent.keyDown(screen.getByLabelText("Session title"), { key: "Escape" });
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Session title")).toBeNull();
  });

  it("deletes only after the Swift confirmation alert", () => {
    const onDelete = vi.fn();
    render(<SessionList {...props({ onDeleteSession: onDelete })} />);
    openMenu("Beta");
    fireEvent.click(screen.getByRole("menuitem", { name: /Delete/ }));
    expect(onDelete).not.toHaveBeenCalled();
    const alert = screen.getByRole("alertdialog", { name: "Delete conversation?" });
    expect(alert.textContent).toContain("“Beta” will be permanently deleted.");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("button", { name: /^Beta,/ }), { key: "Delete" });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith("b");
  });

  it("renders no hover-revealed row buttons (Swift rows are plain)", () => {
    render(<SessionList {...props()} />);
    expect(screen.queryByLabelText(/^Rename /)).toBeNull();
    expect(screen.queryByLabelText(/^Delete /)).toBeNull();
  });

  it("shows no sentence with no sessions", () => {
    render(<SessionList {...props({ sessions: [] })} />);
    expect(screen.queryByText("No chats yet")).toBeNull();
  });

  it("renders every live chat's status from the runtime activity map", () => {
    const row = activityFixture;
    render(
      <SessionList
        {...props({
          sessions: [
            { id: "a", title: "Alpha", updatedAt: 4 },
            { id: "b", title: "Beta", updatedAt: 3 },
            { id: "c", title: "Gamma", updatedAt: 2 },
            { id: "d", title: "Delta", updatedAt: 1 },
            { id: "e", title: "Idle", updatedAt: 0 }
          ],
          activity: {
            // The focused chat and background chats alike.
            a: row({ generating: true, phase: "streaming" }),
            b: row({ generating: true, pendingPermission: true }),
            c: row({ pendingUserInput: true }),
            d: row({ phase: "failed", error: "Provider unreachable" }),
            e: row({})
          }
        })}
      />
    );
    const badge = (title: string): string | null =>
      screen
        .getByRole("button", { name: new RegExp(`^${title},`) })
        .querySelector("[data-status]")
        ?.getAttribute("data-status") ?? null;
    expect(badge("Alpha")).toBe("running");
    expect(badge("Beta")).toBe("needsApproval");
    expect(badge("Gamma")).toBe("needsInput");
    expect(badge("Delta")).toBe("error");
    expect(badge("Idle")).toBeNull();
    // Only a working chat's dot breathes calmly; the attention dots keep the halo pulse.
    const dot = (title: string): string | null | undefined =>
      screen
        .getByRole("button", { name: new RegExp(`^${title},`) })
        .querySelector(".cx-pulse-dot")
        ?.getAttribute("data-calm");
    expect(dot("Alpha")).toBe("true");
    expect(dot("Beta")).toBe("false");
    expect(dot("Gamma")).toBe("false");
    expect(screen.getByLabelText("Generating response")).toBeDefined();
    expect(screen.getByLabelText("Needs approval")).toBeDefined();
    expect(screen.getByLabelText("Needs your answer")).toBeDefined();
    expect(screen.getByLabelText("Last run failed")).toBeDefined();
  });

  it("labels a chat with an empty title like one without a title", () => {
    render(
      <SessionList
        {...props({
          sessions: [
            { id: "e", title: "", updatedAt: 1 },
            { id: "n", title: null, updatedAt: 0 }
          ]
        })}
      />
    );
    expect(screen.getAllByText(uiText("sessions.row.untitled"))).toHaveLength(2);
  });

  it("shows no badge without activity (absent = idle, not loaded)", () => {
    render(<SessionList {...props()} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("opens the Swift context menu from the keyboard and closes on Escape", () => {
    render(<SessionList {...props()} />);
    fireEvent.keyDown(screen.getByRole("button", { name: /^Beta,/ }), {
      key: "F10",
      shiftKey: true
    });
    const menu = screen.getByRole("menu", { name: "Session actions" });
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent?.replace(/[^\x20-\x7e]/g, ""))
    ).toEqual(["Rename", "Delete"]);
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Session actions" })).toBeNull();
  });

  describe("worktree chats", () => {
    const withWorktree = [
      { id: "w", title: "Wt", updatedAt: 3, gitBranch: "mokun/w", worktreePath: "/p/wt" },
      { id: "n", title: "Plain", updatedAt: 2 }
    ];
    it("offers Discard worktree only to a chat with its own worktree", () => {
      render(<SessionList {...props({ sessions: withWorktree, onDiscardWorktree: vi.fn() })} />);
      openMenu("Plain");
      expect(screen.queryByRole("menuitem", { name: /Discard worktree/ })).toBeNull();
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      openMenu("Wt");
      expect(screen.getByRole("menuitem", { name: /Discard worktree/ })).toBeDefined();
    });

    it("keeps the item but disables it, with its reason, while the chat generates", () => {
      render(
        <SessionList
          {...props({
            sessions: withWorktree,
            onDiscardWorktree: vi.fn(),
            activity: { w: activityFixture({ generating: true, phase: "streaming" }) }
          })}
        />
      );
      openMenu("Wt");
      const item = screen.getByRole("menuitem", { name: /Discard worktree/ });
      expect(item.hasAttribute("disabled") || item.getAttribute("aria-disabled") === "true").toBe(
        true
      );
      expect(screen.getByText("Stop the running turn first.")).toBeDefined();
    });

    it("confirms, offers the branch (off by default) and sends the discard", async () => {
      const send = vi.fn(
        async (): Promise<DiscardOutcome> => ({
          kind: "discarded",
          branch: "mokun/w",
          branchDeleted: false,
          branchDeleteError: null
        })
      );
      render(<SessionList {...props({ sessions: withWorktree, onDiscardWorktree: send })} />);
      openMenu("Wt");
      fireEvent.click(screen.getByRole("menuitem", { name: /Discard worktree/ }));
      const alert = screen.getByRole("alertdialog", { name: "Discard this chat's worktree?" });
      expect(alert.textContent).toContain("Its folder is removed and its dev servers stop.");
      const branch = screen.getByRole("checkbox", { name: "Also delete the branch mokun/w" });
      expect((branch as HTMLInputElement).checked).toBe(false);
      expect(send).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Discard worktree" }));
      await waitFor(() =>
        expect(send).toHaveBeenCalledWith("w", {
          deleteBranch: false,
          forceDirty: false,
          forceUnmerged: false
        })
      );
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    });

    it("names the lost files on the second confirm, then each loss resends with its own flag", async () => {
      const send = vi
        .fn<(id: string, o: DiscardOptions) => Promise<DiscardOutcome>>()
        .mockResolvedValueOnce({ kind: "needsForce", risk: { kind: "uncommittedFiles", count: 3 } })
        .mockResolvedValueOnce({ kind: "needsForce", risk: { kind: "unmergedCommits", count: 2 } })
        .mockResolvedValueOnce({
          kind: "discarded",
          branch: "mokun/w",
          branchDeleted: true,
          branchDeleteError: null
        });
      render(<SessionList {...props({ sessions: withWorktree, onDiscardWorktree: send })} />);
      openMenu("Wt");
      fireEvent.click(screen.getByRole("menuitem", { name: /Discard worktree/ }));
      fireEvent.click(screen.getByRole("checkbox"));
      fireEvent.click(screen.getByRole("button", { name: "Discard worktree" }));

      const dirty = await screen.findByRole("alertdialog", {
        name: "Discard uncommitted changes?"
      });
      expect(dirty.textContent).toContain("3 uncommitted files in this worktree will be lost.");
      fireEvent.click(screen.getByRole("button", { name: "Discard anyway" }));

      const unmerged = await screen.findByRole("alertdialog", {
        name: "Delete the unmerged branch?"
      });
      expect(unmerged.textContent).toContain("2 commits on this branch");
      fireEvent.click(screen.getByRole("button", { name: "Delete branch anyway" }));

      await waitFor(() => expect(send).toHaveBeenCalledTimes(3));
      expect(send).toHaveBeenNthCalledWith(1, "w", {
        deleteBranch: true,
        forceDirty: false,
        forceUnmerged: false
      });
      // Confirming the files never confirms the branch.
      expect(send).toHaveBeenNthCalledWith(2, "w", {
        deleteBranch: true,
        forceDirty: true,
        forceUnmerged: false
      });
      expect(send).toHaveBeenNthCalledWith(3, "w", {
        deleteBranch: true,
        forceDirty: true,
        forceUnmerged: true
      });
    });

    it("sends nothing when the confirm is cancelled", () => {
      const send = vi.fn();
      render(<SessionList {...props({ sessions: withWorktree, onDiscardWorktree: send })} />);
      openMenu("Wt");
      fireEvent.click(screen.getByRole("menuitem", { name: /Discard worktree/ }));
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(send).not.toHaveBeenCalled();
    });

    it("starts a chat in a worktree with the typed branch name", async () => {
      const onCreate = vi.fn(async () => null);
      render(
        <SessionList {...props({ onCreateSession: () => {}, onCreateWorktreeSession: onCreate })} />
      );
      fireEvent.click(screen.getByRole("button", { name: "New chat in a worktree" }));
      fireEvent.change(screen.getByLabelText("Branch name (optional)"), {
        target: { value: "feature/x" }
      });
      fireEvent.click(screen.getByRole("button", { name: "Create" }));
      await waitFor(() => expect(onCreate).toHaveBeenCalledWith("feature/x"));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("reads why a worktree chat came up without its worktree", async () => {
      const onCreate = vi.fn(async () => "not a git repository");
      render(
        <SessionList {...props({ onCreateSession: () => {}, onCreateWorktreeSession: onCreate })} />
      );
      fireEvent.click(screen.getByRole("button", { name: "New chat in a worktree" }));
      fireEvent.click(screen.getByRole("button", { name: "Create" }));
      const alert = await screen.findByRole("alertdialog");
      expect(alert.textContent).toContain("Chat created without a worktree — not a git repository");
    });

    it("has no worktree button without the code surface handler", () => {
      render(<SessionList {...props({ onCreateSession: () => {} })} />);
      expect(screen.queryByRole("button", { name: "New chat in a worktree" })).toBeNull();
    });
  });
});
