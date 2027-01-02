/** `mokun [folder]`: the terminal client. Everything it shows comes from the runtime. */

import { UI_LANGUAGE } from "./runtime/no-web-storage.js";

import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";

import {
  getCapabilities,
  ProcessTerminal,
  TuiAltScreen,
  type TerminalColors
} from "@earendil-works/pi-tui";

import { RELEASE_VERSION } from "../../../packages/runtime/src/contracts/release-version.js";
import { ChatStore } from "../../tauri-gui/src/application/chat-store.js";

import { App } from "./app.js";
import { parseArgs, USAGE, type StartOptions } from "./args.js";
import { createDialogs } from "./dialogs.js";
import { createHerdr, type Herdr } from "./herdr.js";
import { bindKeys, createPrompt } from "./keys.js";
import { discoverRuntime } from "./runtime/discover.js";
import { credentialNotice } from "./runtime/health.js";
import { readPreferences } from "./runtime/preferences.js";
import { createNodeTransport } from "./runtime/transport.js";
import { createNotifier } from "./notify.js";
import { layout } from "./screen.js";
import {
  applyStart,
  follow,
  greet,
  newSession,
  refreshCatalog,
  resumeHint,
  stillRunningHint
} from "./session.js";
import { copyText } from "./ui/clipboard.js";
import { selectedText } from "./ui/grid.js";
import { PictureLayer } from "./ui/picture.js";
import { FRAME_MS, spinOn } from "./ui/spinner.js";
import { followTerminal, paint } from "./ui/theme.js";

/** Wait for the terminal to report its colours. @provenance design */
const COLOR_QUERY_MS = 500;
/** How long leaving waits for the runtime to name what goes on. @provenance design */
const GOODBYE_MS = 500;
/** ctrl+shift+f, the only way into the search full screen mode brings along. */
const SEARCH_KEY = "\x1b[102;6u";

/** Full screen mode keeps the focus reports for itself, so they are read before it. */
class WatchedTerminal extends ProcessTerminal {
  watch: (data: string) => void = () => {};
  /** Hands over keys as if they had been pressed. */
  press: (data: string) => void = () => {};
  private readonly pictures = new PictureLayer();

  override write(data: string): void {
    super.write(this.pictures.draw(data));
  }

  override start(onInput: (data: string) => void, onResize: () => void): void {
    this.press = onInput;
    super.start((data) => {
      this.watch(data);
      onInput(data);
    }, onResize);
  }
}

function createApp(terminal: ProcessTerminal, store: ChatStore, folder: string): App {
  const tui = new TuiAltScreen(terminal, false, undefined, {
    searchMatchStyle: paint.found,
    searchCurrentMatchStyle: paint.foundHere,
    copySelection: async (text) => {
      copyText(terminal, selectedText(text));
      return true;
    }
  });
  const app = new App(tui, store, folder);
  const chosen = readPreferences();
  app.petWanted = chosen.pet;
  app.sidebarWanted = chosen.sidebar;
  app.notifyWanted = chosen.notify;
  // Asked before the screen starts: full screen mode reports iTerm2 as unable to show pictures.
  app.pictures = getCapabilities().images;
  return app;
}

/** Draws in the terminal's own colours, also after it changes between light and dark. */
function followColors(app: App): void {
  const adopt = (colors: TerminalColors) => {
    followTerminal(colors);
    app.tui.invalidate();
    app.refresh();
  };
  // The first answer often comes late, since the chat is drawn while it is on its way.
  const ask = () =>
    void app.tui
      .queryTerminalColors({ timeoutMs: COLOR_QUERY_MS, onLateReply: adopt })
      .then((colors) => colors.background && adopt(colors));
  app.tui.onTerminalColorSchemeChange(ask);
  app.tui.setTerminalColorSchemeNotifications(true);
  ask();
}

/** Leaves on a signal, on quit and on a crash, with the terminal as it was found. */
function createQuit(
  app: App,
  clock: NodeJS.Timeout,
  startedIn: string,
  herdr: Herdr | null
): () => void {
  let leaving = false;
  const quit = () => {
    if (leaving) return;
    leaving = true;
    clearInterval(clock);
    herdr?.release();
    app.petWanted = false; // the screen left behind in the scrollback carries no picture
    app.tui.stop();
    // Printed once the screen is the shell's again, so that it stays.
    const back = resumeHint(app.view(), app.folder, startedIn);
    if (back) process.stdout.write(`${back}\n`);
    const named = stillRunningHint(app).then((line) => line && process.stdout.write(`${line}\n`));
    const late = new Promise((done) => setTimeout(done, GOODBYE_MS));
    // Only the sockets close: the runtime is shared and ends by itself.
    void Promise.race([named, late])
      .then(() => app.store.disconnect())
      .finally(() => process.exit(0));
  };
  for (const signal of ["SIGTERM", "SIGHUP", "SIGINT"] as const) process.on(signal, quit);
  process.on("uncaughtException", (error) => {
    app.tui.stop();
    console.error(error);
    process.exit(1);
  });
  return quit;
}

/** The runtime of this folder with a store on it; starting one takes a moment. */
async function reach(folder: string) {
  const started = spinOn(process.stderr, "Starting Mokun…");
  try {
    const runtime = await discoverRuntime(folder);
    const view = runtime.views ? randomUUID() : null;
    const transport = createNodeTransport(runtime, UI_LANGUAGE, view, () =>
      discoverRuntime(folder)
    );
    const store = new ChatStore(transport);
    await store.connect(folder, "code");
    return { runtime, store, running: transport.running };
  } finally {
    started();
  }
}

async function open(options: StartOptions): Promise<void> {
  const { folder } = options;
  if (!process.stdin.isTTY) throw new Error("This needs a terminal; `mokun -p <text>` does not");
  const { runtime, store, running } = await reach(folder);

  const terminal = new WatchedTerminal();
  const app = createApp(terminal, store, folder);
  app.running = running;
  // A runtime started for this client has no window on it yet; a running one may have the app's.
  app.sharedChat = !runtime.views && runtime.attached;
  const session = newSession(app);
  const clock = setInterval(() => {
    if (session.runningSince) app.refresh();
  }, FRAME_MS);
  // Read now: the folder may be gone by the time of leaving.
  const startedIn = realpathSync(process.cwd());
  const herdr = createHerdr(app, startedIn);
  const quit = createQuit(app, clock, startedIn, herdr);
  const prompt = createPrompt(session);
  layout(session, prompt);
  bindKeys(session, prompt, quit);
  const dialogs = createDialogs(app);
  const notifier = createNotifier(app, (data) => app.tui.terminal.write(data));
  app.find = (text) => {
    terminal.press(SEARCH_KEY);
    if (text) terminal.press(text);
  };
  terminal.watch = (data) => void notifier.focus(data);
  follow(session, () => {
    dialogs();
    notifier.sync();
    herdr?.sync();
  });
  app.tui.setFocus(prompt);
  app.tui.start();
  followColors(app);
  await refreshCatalog(session);
  void greet(session).catch(() => {}); // the unnamed greeting stands
  dialogs();
  herdr?.sync();
  if (runtime.note) app.say(runtime.note);
  // Stays until something else is said, such as the key `/connect` just set.
  const keyNotice = credentialNotice(runtime.modelCredential);
  if (keyNotice) app.say(keyNotice, null);
  app.attempt(() => applyStart(session, options));
}

async function main(): Promise<void> {
  const request = parseArgs(process.argv.slice(2), process.env.MOKUN_TUI_WORKSPACE);
  if (request.kind === "help") process.stdout.write(USAGE);
  else if (request.kind === "version") process.stdout.write(`${RELEASE_VERSION}\n`);
  else if (request.kind === "error") {
    console.error(`mokun: ${request.message}\n\n${USAGE}`);
    process.exitCode = 2;
  } else await open(request.options);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
