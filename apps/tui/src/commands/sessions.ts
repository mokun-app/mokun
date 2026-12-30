/** Chats of this project: list, switch, search, new, rename, archive, export. */

import { existsSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import type { GlobalSearchResult } from "@mokun/runtime";

import { abbreviateHomePath } from "../../../tauri-gui/src/domain/abbreviate-home-path.js";
import { sessionRowStatus } from "../../../tauri-gui/src/application/session-activity.js";
import { groupByDate } from "../../../tauri-gui/src/features/sessions/session-date-groups.js";
import { uiText } from "../../../tauri-gui/src/i18n/ui-text.js";

import type { App, Command } from "../app.js";
import { original } from "../runtime/sanitize.js";
import type { ListItem, ListOptions, ListPanel } from "../ui/panel.js";
import { records, str, when, isRecord } from "./values.js";

type GlobalSearchHit = GlobalSearchResult["chats"][number];

type Row = Record<string, unknown>;

/** What a chat is doing, before how old it is. */
function sessionHint(app: App, session: Row): string {
  const state = sessionRowStatus(app.view().sessionActivity[str(session.id)]);
  return [
    state ? `● ${uiText(`sessions.row.status.${state}`)}` : "",
    session.id === app.view().focusedSessionId ? "open" : "",
    session.headless ? "script" : "",
    when(session.updatedAt)
  ]
    .filter(Boolean)
    .join(" · ");
}

class SessionMenu {
  private all: Row[] = [];
  /** The chat of each list row; the first row starts a new one. */
  private rows: Array<Row | null> = [];
  private archived = false;
  private panel: ListPanel | null = null;

  constructor(private readonly app: App) {}

  async open(): Promise<void> {
    await this.load();
    const { panel } = this.app.list({
      title: "Chats of this project",
      items: this.items(),
      columns: true,
      keys: this.keys()
    });
    this.panel = panel;
    // The chat on screen, so that enter twice leaves everything as it is.
    const open = this.rows.findIndex((row) => row?.id === this.app.view().focusedSessionId);
    panel.select(open);
  }

  /** The runtime's order: pinned, manual order, archive (`session-list-filing.ts`). */
  private async load(): Promise<void> {
    this.all = records(await this.app.call("listSessions"), "sessions");
    if (this.panel) this.panel.options.items = this.items();
    this.app.refresh();
  }

  private items(): ListItem[] {
    const shown = this.all.filter((session) => Boolean(session.archivedAt) === this.archived);
    const groups = groupByDate(shown, new Date(), (session) => ({
      at: Number(session.updatedAt ?? 0),
      pinned: Boolean(session.pinnedAt)
    }));
    const chats = groups.flatMap(({ id, items }) =>
      items.map((session) => ({ session, section: uiText(`sessions.group.${id}`) }))
    );
    this.rows = [null, ...chats.map(({ session }) => session)];
    const start: ListItem = {
      section: this.archived ? "Archive" : "Start",
      label: "New chat",
      hint: "/new",
      run: () => this.go("createSession", {})
    };
    return [
      start,
      ...chats.map(({ session, section }) => ({
        section,
        label: str(session.title, uiText("sessions.row.untitled")),
        hint: sessionHint(this.app, session),
        run: () => this.go("switchSession", { id: session.id })
      }))
    ];
  }

  private go(method: string, params: Row): void {
    this.app.closeAll();
    this.app.attempt(() => this.app.call(method, params));
  }

  /** Changes a chat and shows the list as it is afterwards. */
  private change(method: string, params: Row): void {
    this.app.attempt(async () => {
      await this.app.call(method, params);
      await this.load();
    });
  }

  private keys(): NonNullable<ListOptions["keys"]> {
    const act = (key: string, label: string, run: (id: string, row: Row) => void) => ({
      key,
      label,
      run: (_item: ListItem, index: number) => {
        const session = this.rows[index];
        if (session) run(str(session.id), session);
      }
    });
    return [
      act("ctrl+r", "rename", (id, row) =>
        this.app.ask("Rename chat", [], (title) => this.change("renameSession", { id, title }), {
          initial: str(row.title)
        })
      ),
      act("ctrl+t", "pin", (id, row) =>
        this.change("setSessionPinned", { id, pinned: !row.pinnedAt })
      ),
      act("ctrl+a", "archive", (id, row) =>
        this.change("setSessionArchived", { id, archived: !row.archivedAt })
      ),
      act("ctrl+d", "delete", (id, row) =>
        this.app.confirm(
          "Delete chat",
          [`“${str(row.title, uiText("sessions.row.untitled"))}” is removed for good.`],
          () => this.change("deleteSession", { id })
        )
      ),
      {
        key: "tab",
        label: "archived chats",
        run: () => {
          this.archived = !this.archived;
          if (this.panel) this.panel.options.items = this.items();
        }
      }
    ];
  }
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

const FORMAT_NAMES: ReadonlyMap<string, "html" | "markdown"> = new Map([
  ["html", "html"],
  ["markdown", "markdown"],
  ["md", "markdown"]
]);

/** Long enough to read a path and copy it. @provenance design */
const SAVED_NOTICE_MS = 15_000;

/** Where a file nobody named goes: the project is not littered with it. */
function freeDownload(filename: string): string {
  const downloads = path.join(os.homedir(), "Downloads");
  // A name a shell takes without quotes.
  const { name, ext } = path.parse(filename.replace(/[\s@-]+/g, "-").replace(/^-+/, ""));
  for (let count = 1; ; count += 1) {
    const own = `${name}${count > 1 ? `-${count}` : ""}${ext}`;
    const target = path.join(existsSync(downloads) ? downloads : os.homedir(), own);
    if (!existsSync(target)) return target;
  }
}

/** The argument names a format or a file; a file's ending chooses its format. */
async function exportChat(app: App, argument: string): Promise<void> {
  const named = argument.trim();
  const asked = FORMAT_NAMES.get(named);
  const file = asked ? "" : named.replace(/^~(?=$|[\\/])/, os.homedir());
  const format = asked ?? (/\.html?$/i.test(file) ? "html" : "markdown");
  const result = original(await app.call("exportSession", { format }));
  if (!isRecord(result)) return;
  const target = file
    ? path.resolve(app.folder, file)
    : freeDownload(path.basename(str(result.filename, `chat.${format}`)));
  writeFileSync(target, str(result.content), { flag: "wx" });
  app.say(`Saved ${abbreviateHomePath(target, os.homedir())}`, SAVED_NOTICE_MS);
}

function create(extra: Record<string, unknown>) {
  return (app: App) => app.attempt(() => app.call("createSession", extra), "New chat");
}

export const sessionCommands: Command[] = [
  { name: "new", alias: "clear", description: "Start a new chat", run: create({}) },
  { name: "incognito", description: "A chat that is not saved", run: create({ incognito: true }) },
  {
    name: "worktree",
    description: "New chat in its own git worktree",
    run: create({ useWorktree: true })
  },
  {
    name: "sessions",
    alias: "resume",
    description: "Switch, rename, pin, archive and delete chats",
    run: (app) => new SessionMenu(app).open()
  },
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
    description: "Save this chat: /export [html or file name]",
    run: exportChat
  }
];
