/** Chats of this project: list, switch, search, new, rename, archive, export. */

import { writeFileSync } from "node:fs";
import path from "node:path";

import type { GlobalSearchResult } from "@mokun/runtime";

import type { App, Command } from "../app.js";
import { original } from "../runtime/sanitize.js";
import type { ListItem } from "../ui/panel.js";
import { records, str, when, isRecord } from "./values.js";

type GlobalSearchHit = GlobalSearchResult["chats"][number];

async function sessions(app: App): Promise<void> {
  // The runtime's order: pinned, manual order, archive (`session-list-filing.ts`).
  const all = records(await app.call("listSessions"), "sessions");
  const current = app.view().focusedSessionId;
  const items = all.map((session) => ({
    label: str(session.title, "Untitled"),
    hint: [
      when(session.updatedAt),
      session.id === current ? "open" : "",
      session.pinnedAt ? "pinned" : "",
      session.archivedAt ? "archived" : ""
    ]
      .filter(Boolean)
      .join(" · "),
    run: () => {
      app.closeAll();
      app.attempt(() => app.call("switchSession", { id: session.id }));
    }
  }));
  const act = (
    label: string,
    key: string,
    run: (id: string, row: Record<string, unknown>) => void
  ) => ({
    key,
    label,
    run: (_item: unknown, index: number) => {
      const session = all[index];
      app.closeAll();
      if (session) run(str(session.id), session);
    }
  });
  app.list({
    title: "Chats",
    items,
    empty: "No chats yet",
    keys: [
      act("rename", "ctrl+r", (id, row) =>
        app.ask("Rename chat", [str(row.title)], (title) =>
          app.attempt(() => app.call("renameSession", { id, title }), "Renamed")
        )
      ),
      act("pin", "ctrl+t", (id, row) =>
        app.attempt(
          () => app.call("setSessionPinned", { id, pinned: !row.pinnedAt }),
          row.pinnedAt ? "Unpinned" : "Pinned"
        )
      ),
      act("archive", "ctrl+a", (id, row) =>
        app.attempt(
          () => app.call("setSessionArchived", { id, archived: !row.archivedAt }),
          row.archivedAt ? "Restored" : "Archived"
        )
      ),
      act("delete", "ctrl+d", (id, row) =>
        app.confirm("Delete chat", [`“${str(row.title, "Untitled")}” is removed for good.`], () =>
          app.attempt(() => app.call("deleteSession", { id }), "Deleted")
        )
      )
    ]
  });
}

function searchItem(app: App, hit: GlobalSearchHit): ListItem {
  const open = (id: string) => () => {
    app.closeAll();
    app.attempt(() => app.call("switchSession", { id }));
  };
  const item = { label: hit.title, detail: hit.subtitle };
  switch (hit.kind) {
    case "chat":
      return { ...item, hint: when(hit.modifiedAt), run: open(original(hit).id) };
    case "artifact": {
      // A file opens the chat that made it; a terminal cannot show the file's own view.
      const chat = original(hit).sessionId;
      return chat
        ? { ...item, hint: `file · ${hit.sessionTitle ?? "open its chat"}`, run: open(chat) }
        : { ...item, hint: "file", detail: hit.absolutePath ?? hit.path ?? hit.id };
    }
    case "project":
      return { ...item, hint: "project · open it in the app" };
  }
}

async function search(app: App, query: string): Promise<void> {
  // `workspace`: the chats of the folder this runtime serves.
  const result = (await app.call("searchEverything", {
    query,
    scope: "workspace",
    kinds: ["chat", "artifact"],
    fresh: true
  })) as GlobalSearchResult;
  const hits = [...result.chats, ...result.artifacts, ...result.projects];
  app.list({
    title: `Search: ${query}`,
    empty: "No match",
    items: hits.map((hit) => searchItem(app, hit))
  });
}

async function exportChat(app: App, argument: string): Promise<void> {
  const format = argument.trim() === "html" ? "html" : "markdown";
  const result = original(await app.call("exportSession", { format }));
  if (!isRecord(result)) return;
  const target = path.join(app.folder, path.basename(str(result.filename, `chat.${format}`)));
  writeFileSync(target, str(result.content), { flag: "wx" });
  app.say(`Saved ${path.basename(target)}`);
}

function create(extra: Record<string, unknown>) {
  return (app: App) => app.attempt(() => app.call("createSession", extra), "New chat");
}

export const sessionCommands: Command[] = [
  { name: "new", description: "Start a new chat", run: create({}) },
  { name: "incognito", description: "A chat that is not saved", run: create({ incognito: true }) },
  {
    name: "worktree",
    description: "New chat in its own git worktree",
    run: create({ useWorktree: true })
  },
  { name: "sessions", description: "Switch, rename, delete chats", run: sessions },
  {
    name: "search",
    description: "Search this project's chats",
    run: (app, argument) => {
      const run = (query: string) => app.attempt(() => search(app, query));
      if (argument) return run(argument);
      app.ask("Search chats", [], run);
    }
  },
  {
    name: "export",
    description: "Save this chat as markdown (or html)",
    run: exportChat
  }
];
