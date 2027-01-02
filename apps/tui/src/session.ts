/** The chat on screen: what it is called, sending into it, and opening it as the command line asked. */

import type { ChatStoreView } from "../../tauri-gui/src/application/chat-store.js";
import {
  composerSendOptions,
  readComposerCommands
} from "../../tauri-gui/src/domain/composer-commands.js";
import { pickStartGreeting } from "../../tauri-gui/src/features/welcome/welcome-greetings.js";

import type { App } from "./app.js";
import type { StartOptions } from "./args.js";
import { editableText } from "./commands/chat.js";
import { commands, namesOf, runCommand, runtimeCommands } from "./commands/index.js";
import { switchModel } from "./commands/models.js";
import { isRecord, records, str } from "./commands/values.js";
import { original } from "./runtime/sanitize.js";
import { runShell } from "./shell.js";

export interface Session {
  app: App;
  runtimeList: Array<Record<string, unknown>>;
  title: string;
  greeting: string;
  runningSince: number | null;
  /** Servers the runtime reports as not connected for a reason; null while it has not said. */
  mcpFailing: number | null;
}

export function newSession(app: App): Session {
  const greeting = pickStartGreeting("");
  return {
    app,
    runtimeList: [],
    title: "New chat",
    greeting,
    runningSince: null,
    mcpFailing: null
  };
}

/**
 * Asks which servers failed whenever the connected count changes. The runtime answers once its
 * connection attempts are over, so until then they are still connecting.
 */
export function serverWatch(session: Session): () => void {
  const { app } = session;
  let seen = "";
  return () => {
    const { mcpConnected, mcpTotal } = app.view().stream.scalars;
    const counts = `${mcpConnected}/${mcpTotal}`;
    if (counts === seen || !(Number(mcpTotal) > Number(mcpConnected))) return;
    seen = counts;
    session.mcpFailing = null;
    void app.call("listMcpServers").then(
      (result) => {
        if (seen !== counts) return;
        const failed = records(result, "servers").filter(
          (server) => server.connectError || server.needsSignIn
        );
        session.mcpFailing = failed.length;
        app.refresh();
      },
      () => {} // Unknown stays unknown.
    );
  };
}

/** What opens the chat on screen again; null where there is nothing to come back to. */
export function resumeCommand(view: ChatStoreView, folder: string, cwd: string): string[] | null {
  const id = view.focusedSessionId;
  if (!id || view.incognito || !view.stream.messages.length) return null;
  return ["mokun", ...(folder === cwd ? [] : [folder]), "-r", id];
}

/** The line that leads back to the chat on screen. */
export function resumeHint(view: ChatStoreView, folder: string, cwd: string): string | null {
  const command = resumeCommand(view, folder, cwd);
  if (!command) return null;
  const words = command.map((word) => (/\s/.test(word) ? JSON.stringify(word) : word));
  return `Back to this chat: ${words.join(" ")}`;
}

/** The chat's commands that go on without the client; null when there are none or nobody answers. */
export async function stillRunningHint(app: Pick<App, "call">): Promise<string | null> {
  try {
    const running = records(await app.call("listInspectorShellTasks", {}), "tasks").filter(
      (task) => task.status === "running"
    );
    if (!running.length) return null;
    const commands = running.map((task) => str(task.command).split("\n", 1)[0]);
    return `Still running, /tasks stops it: ${commands.join("; ")}`;
  } catch {
    return null;
  }
}

/** Nothing was said in this chat yet. */
export function isEmptyChat(app: App): boolean {
  const { stream } = app.view();
  return !stream.messages.length && !stream.liveTurn && stream.scalars.generating !== true;
}

/** Throws when the message did not leave, so that its text can go back into the prompt. */
export async function send(session: Session, text: string): Promise<void> {
  const { app } = session;
  const { editing } = app.draft;
  if (editing) {
    await editing.submit(text);
    app.endEdit();
    return app.say(editing.done ?? "Saved");
  }
  const trimmed = text.trim();
  if (trimmed.startsWith("!") && trimmed.length > 1) return runShell(app, trimmed.slice(1).trim());
  const slash = /^\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  const local = slash && commands().find((entry) => namesOf(entry).includes(slash[1]!));
  if (local) return runCommand(app, local, slash[2] ?? "");
  if (slash && !session.runtimeList.some((entry) => str(entry.id) === slash[1])) {
    throw new Error(`There is no command /${slash[1]} · ctrl+p lists them`);
  }
  const known = readComposerCommands({ commands: session.runtimeList.map(original) });
  const servers = original(app.view().stream.sessionChatMcpServers);
  const attachments = app.draft.ids();
  const result = await app.store.sendMessage(text, {
    ...composerSendOptions(text, known, servers),
    ...(attachments.length ? { attachments } : {})
  });
  if (!result.ok) throw new Error(result.reason ?? "The message was not accepted");
  app.draft.clear();
}

export async function refreshCatalog(session: Session): Promise<void> {
  const { app } = session;
  session.runtimeList = await runtimeCommands(app);
  const id = app.view().focusedSessionId;
  const list = records(await app.call("listSessions"), "sessions");
  session.title = str(list.find((entry) => entry.id === id)?.title, "New chat");
  app.refresh();
}

/** The person's name, when Settings hold one, greets by the time of day. */
export async function greet(session: Session): Promise<void> {
  const settings = await session.app.call("getSettings");
  const name = isRecord(settings) ? str(settings.preferredName) : "";
  if (name) session.greeting = pickStartGreeting(name);
  session.app.refresh();
}

/** Follows the chat: its run clock, and its title and commands when it or its run changes. */
export function follow(session: Session, onChange: () => void): () => void {
  const { app } = session;
  let chatId = "";
  let generating = false;
  let listRevision = 0;
  let draftChat = "";
  const watchServers = serverWatch(session);
  return app.store.subscribe(() => {
    const view = app.view();
    const focused = view.focusedSessionId;
    if (focused && focused !== draftChat) {
      if (draftChat) app.switchChat(draftChat, focused);
      draftChat = focused;
    }
    watchServers();
    const busy = view.stream.scalars.generating === true;
    if (busy && !generating) session.runningSince = Date.now();
    if (!busy) session.runningSince = null;
    const renamed = view.sessionListRevision !== listRevision;
    listRevision = view.sessionListRevision;
    if (renamed || view.focusedSessionId !== chatId || (generating && !busy)) {
      chatId = view.focusedSessionId ?? "";
      void refreshCatalog(session).catch(() => {});
    }
    generating = busy;
    onChange();
    app.refresh();
  });
}

/**
 * The chat `--resume` or `--continue` means: an id or its beginning, else the newest. A
 * script's chat nobody has opened counts as newest only when there is no other.
 */
export function chatToOpen(
  list: ReadonlyArray<Record<string, unknown>>,
  options: Pick<StartOptions, "continueLast" | "resume">
): string | null {
  if (options.resume) {
    const found = list.filter((entry) => str(entry.id).startsWith(options.resume!));
    const exact = found.find((entry) => entry.id === options.resume);
    if (!found.length) throw new Error(`There is no chat ${options.resume} in this project`);
    if (found.length > 1 && !exact) throw new Error(`Several chats start with ${options.resume}`);
    return str((exact ?? found[0]!).id);
  }
  if (!options.continueLast) return null;
  const open = list.filter((entry) => !entry.archivedAt);
  if (!open.length) throw new Error("This project has no chat to continue yet");
  const seen = open.filter((entry) => !entry.headless || entry.openedAt);
  const newest = (seen.length ? seen : open).reduce((a, b) =>
    Number(b.updatedAt) > Number(a.updatedAt) ? b : a
  );
  return str(newest.id);
}

/** Chats whose messages arrow up reaches after a start. @provenance design */
const RECALLED_CHATS = 3;

/** Fills the prompt's history from this project's latest chats, the newest message last. */
async function recallPrompts(app: App): Promise<void> {
  const list = records(original(await app.call("listSessions")), "sessions");
  const open = app.view().focusedSessionId;
  const age = (entry: Record<string, unknown>) =>
    entry.id === open ? Infinity : Number(entry.updatedAt);
  const own = list
    .filter((entry) => !entry.headless && !entry.origin && !entry.importedFrom)
    .sort((a, b) => age(b) - age(a))
    .slice(0, RECALLED_CHATS)
    .reverse();
  const chats = await Promise.all(own.map(({ id }) => app.call("peekSession", { id })));
  for (const chat of chats) {
    for (const raw of records(original(chat), "messages")) {
      if (raw.role === "user" && raw.audience !== "control") {
        app.prompt?.addToHistory(editableText(str(raw.text)));
      }
    }
  }
}

/** Applies the command line's options, in the order they build on each other. */
export async function applyStart(session: Session, options: StartOptions): Promise<void> {
  const { app } = session;
  if (options.continueLast || options.resume) {
    const id = chatToOpen(records(original(await app.call("listSessions")), "sessions"), options);
    if (id) await app.call("switchSession", { id });
  }
  // Before anything is sent, which belongs after what was sent earlier.
  await recallPrompts(app).catch(() => {}); // arrow up then starts empty
  if (options.mode) await app.call("setApprovalMode", { mode: options.mode });
  if (options.model) await switchModel(app, options.model);
  if (options.prompt) await send(session, options.prompt);
}
