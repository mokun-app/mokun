/** `mokun-tui [folder]`: the terminal client. Everything it shows comes from the runtime. */

import "./runtime/no-web-storage.js";

import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  Editor,
  getCapabilities,
  HStack,
  isKeyRelease,
  Key,
  matchesKey,
  ProcessTerminal,
  ScrollView,
  TuiAltScreen,
  VStack
} from "@earendil-works/pi-tui";

import { ChatStore } from "../../tauri-gui/src/application/chat-store.js";
import {
  composerSendOptions,
  readComposerCommands
} from "../../tauri-gui/src/domain/composer-commands.js";

import { App } from "./app.js";
import { commands, palette, runCommand, runtimeCommands } from "./commands/index.js";
import { cycleMode, detailFetcher } from "./commands/chat.js";
import { records, str } from "./commands/values.js";
import { createDialogs } from "./dialogs.js";
import { discoverRuntime, type DiscoveredRuntime } from "./runtime/discover.js";
import { credentialNotice } from "./runtime/health.js";
import { readPreferences } from "./runtime/preferences.js";
import { original } from "./runtime/sanitize.js";
import { createNodeTransport } from "./runtime/transport.js";
import { createCompletion } from "./ui/complete.js";
import { Pet, PET_MIN_ROWS } from "./ui/pet.js";
import { Sidebar, SIDEBAR_WIDTH } from "./ui/sidebar.js";
import { Footer, Header } from "./ui/status.js";
import { editorTheme, followBackground, paint } from "./ui/theme.js";
import { Transcript } from "./ui/transcript.js";

/** Columns below which the sidebar gives way to the chat. @provenance design */
const SIDEBAR_MIN_COLUMNS = 100;
/** Window for the second ctrl+c. @provenance design */
const QUIT_AGAIN_MS = 1_500;
/** Wait for the terminal to report its colours. @provenance design */
const COLOR_QUERY_MS = 500;
/** Redraw interval while a run works, for its clock. @provenance design */
const CLOCK_MS = 1_000;

function locale(): string {
  return (process.env.LC_ALL || process.env.LANG || "en").split(/[_.]/)[0] || "en";
}

interface Session {
  app: App;
  runtimeList: Array<Record<string, unknown>>;
  title: string;
  runningSince: number | null;
}

async function send(session: Session, text: string): Promise<void> {
  const { app } = session;
  const slash = /^\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  const local = slash && commands().find((entry) => entry.name === slash[1]);
  if (local) return runCommand(app, local, slash[2] ?? "");
  const known = readComposerCommands({ commands: session.runtimeList.map(original) });
  const servers = original(app.view().stream.sessionChatMcpServers);
  const options = composerSendOptions(text, known, servers);
  const result = await app.store.sendMessage(text, options);
  if (!result.ok) app.say(result.reason ?? "The message was not accepted");
  else if (result.queued) app.say("Queued · /queue");
}

async function refreshCatalog(session: Session): Promise<void> {
  const { app } = session;
  session.runtimeList = await runtimeCommands(app);
  const id = app.view().focusedSessionId;
  const list = records(await app.call("listSessions"), "sessions");
  session.title = str(list.find((entry) => entry.id === id)?.title, "New chat");
  app.refresh();
}

function layout(session: Session, editor: Editor): void {
  const { app } = session;
  const tui = app.tui as TuiAltScreen;
  const sidebarShown = () => app.sidebarWanted && tui.terminal.columns >= SIDEBAR_MIN_COLUMNS;
  const status = {
    view: () => app.view(),
    folder: () => app.folder.replace(os.homedir(), "~"),
    notice: () => app.notice,
    shared: () => app.sharedChat,
    runningSince: () => session.runningSince,
    sidebarShown
  };
  const transcript = new Transcript({
    view: () => app.view(),
    details: async (messageId) => {
      const chat = app.view().focusedSessionId ?? "";
      return app.store.fetchMessageDetails(chat, messageId, detailFetcher(app));
    },
    redraw: () => app.refresh(),
    expanded: () => app.expanded,
    welcome: () => [
      "",
      paint.accentBold("What should Mokun do here?"),
      paint.muted("Type a task. / for commands, @ for files, ? in /help for keys.")
    ]
  });
  const chat = new ScrollView(transcript, {
    follow: "end",
    primary: true,
    scrollbar: "auto",
    scrollbarThumbStyle: paint.muted,
    scrollbarTrackStyle: paint.faint
  });
  const side = new ScrollView(new Sidebar({ view: () => app.view(), title: () => session.title }));
  tui.setLayoutRoot(
    new VStack([
      { component: new Header(status), basis: "auto", shrink: 0 },
      {
        component: new HStack(
          [
            { component: chat, basis: 0, grow: 1, minSize: 20 },
            { component: side, basis: SIDEBAR_WIDTH, shrink: 0, visible: sidebarShown }
          ],
          { gap: 1 }
        ),
        basis: 0,
        grow: 1,
        minSize: 3
      },
      {
        component: new Pet({
          protocol: app.pictures,
          mood: () => app.view().stream.scalars.companionMood,
          redraw: () => app.refresh()
        }),
        basis: "auto",
        shrink: 0,
        visible: () => app.petWanted && tui.terminal.rows >= PET_MIN_ROWS && app.pictures !== null
      },
      { component: editor, basis: "auto", shrink: 1, minSize: 3 },
      { component: new Footer(status), basis: "auto", shrink: 0 }
    ])
  );
}

function bindKeys(session: Session, editor: Editor, quit: () => void): void {
  const { app } = session;
  let lastInterrupt = 0;
  app.tui.addInputListener((data) => {
    if (isKeyRelease(data)) return undefined;
    const consume = { consume: true };
    if (matchesKey(data, Key.ctrl("c"))) {
      if (app.hasOverlay()) app.dismissTop();
      else if (editor.getText()) editor.setText("");
      else if (Date.now() - lastInterrupt < QUIT_AGAIN_MS) quit();
      else {
        // Only this press arms the quit: closing a box must not leave quit one key away.
        lastInterrupt = Date.now();
        app.say("Press ctrl+c again to quit");
      }
      return consume;
    }
    if (app.hasOverlay()) return undefined;
    if (matchesKey(data, Key.shift("tab"))) cycleMode(app);
    else if (matchesKey(data, Key.ctrl("p"))) {
      palette(
        app,
        session.runtimeList.map((entry) => ({
          name: str(entry.id),
          hint: str(entry.label),
          run: () => editor.setText(`/${str(entry.id)} `)
        }))
      );
    } else if (matchesKey(data, Key.ctrl("o"))) app.expanded = !app.expanded;
    else if (matchesKey(data, Key.ctrl("b"))) app.sidebarWanted = !app.sidebarWanted;
    else if (matchesKey(data, Key.ctrl("j"))) editor.insertTextAtCursor("\n");
    else if (
      matchesKey(data, Key.escape) &&
      !editor.isShowingAutocomplete() &&
      app.view().stream.scalars.generating === true
    ) {
      app.attempt(() => app.call("cancel"), "Stopped");
    } else return undefined;
    app.refresh();
    return consume;
  });
}

function createEditor(session: Session): Editor {
  const { app } = session;
  const editor = new Editor(app.tui, editorTheme, { paddingX: 1, autocompleteMaxVisible: 8 });
  editor.setAutocompleteProvider(
    createCompletion({
      commands: () => [
        ...commands().map(({ name, description }) => ({ name, description })),
        ...session.runtimeList.map((entry) => ({
          name: str(entry.id),
          description: str(entry.detail)
        }))
      ],
      files: async (query) => {
        const result = await app.call("searchWorkspaceFiles", { query, limit: 20 });
        return records(result, "results").map((hit) => str(hit.path));
      }
    })
  );
  editor.onSubmit = (text) => {
    if (!text.trim()) return;
    editor.addToHistory(text);
    app.attempt(() => send(session, text));
  };
  return editor;
}

function follow(session: Session, onChange: () => void): () => void {
  const { app } = session;
  let chatId = "";
  let generating = false;
  let listRevision = 0;
  return app.store.subscribe(() => {
    const view = app.view();
    const busy = view.stream.scalars.generating === true;
    if (busy && !generating) session.runningSince = Date.now();
    if (!busy) session.runningSince = null;
    // The title and command list change with the chat and when a turn ends.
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

async function main(): Promise<void> {
  const folder = path.resolve(process.argv[2] ?? process.env.MOKUN_TUI_WORKSPACE ?? ".");
  if (!statSync(folder).isDirectory()) throw new Error(`${folder} is not a folder`);
  if (!process.stdin.isTTY)
    throw new Error("mokun-tui needs a terminal; use `mokun exec` for scripts");
  process.stderr.write("Starting Mokun…\n");
  const runtime: DiscoveredRuntime = await discoverRuntime(folder);
  const view = runtime.views ? randomUUID() : null;
  const store = new ChatStore(
    createNodeTransport(runtime, locale(), view, () => discoverRuntime(folder))
  );
  await store.connect(folder, "code");

  const tui = new TuiAltScreen(new ProcessTerminal(), false, undefined, {
    searchMatchStyle: paint.inverse,
    searchCurrentMatchStyle: paint.accentBold
  });
  const app = new App(tui, store, folder);
  app.petWanted = readPreferences().pet;
  // A runtime started for this client has no window on it yet; a running one may have the app's.
  app.sharedChat = !runtime.views && runtime.attached;
  // Asked before the screen starts: full screen mode reports iTerm2 as unable to show pictures.
  app.pictures = getCapabilities().images;
  const session: Session = { app, runtimeList: [], title: "New chat", runningSince: null };
  const clock = setInterval(() => {
    if (session.runningSince) app.refresh();
  }, CLOCK_MS);

  let leaving = false;
  const quit = () => {
    if (leaving) return;
    leaving = true;
    clearInterval(clock);
    app.petWanted = false; // the screen left behind in the scrollback carries no picture
    tui.stop();
    // Only the sockets close: the runtime is shared and ends by itself.
    void store.disconnect().finally(() => process.exit(0));
  };
  for (const signal of ["SIGTERM", "SIGHUP", "SIGINT"] as const) process.on(signal, quit);
  process.on("uncaughtException", (error) => {
    tui.stop();
    console.error(error);
    process.exit(1);
  });

  const editor = createEditor(session);
  layout(session, editor);
  bindKeys(session, editor, quit);
  const dialogs = createDialogs(app);
  follow(session, dialogs);
  tui.setFocus(editor);
  tui.start();
  void tui.queryTerminalColors({ timeoutMs: COLOR_QUERY_MS }).then(({ background }) => {
    if (!background) return;
    followBackground(background);
    tui.invalidate();
    app.refresh();
  });
  await refreshCatalog(session);
  dialogs();
  if (runtime.note) app.say(runtime.note);
  // Stays until something else is said, such as the key `/connect` just set.
  const keyNotice = credentialNotice(runtime.modelCredential);
  if (keyNotice) app.say(keyNotice, null);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
