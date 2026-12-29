/** The two screens: the start of an empty chat, and the running conversation. */

import os from "node:os";

import {
  HStack,
  ScrollView,
  Spacer,
  VStack,
  type TuiAltScreen,
  type TuiMouseEvent
} from "@earendil-works/pi-tui";

import { RELEASE_VERSION } from "../../../packages/runtime/src/contracts/release-version.js";

import type { App } from "./app.js";
import { Dock } from "./boxes.js";
import { detailFetcher } from "./commands/chat.js";
import { openSubAgent, runs } from "./commands/work.js";
import { isEmptyChat, type Session } from "./session.js";
import { AIRY_COLUMNS, AIRY_ROWS, Blank, COLUMN_MAX, EDGE } from "./ui/grid.js";
import { HomeFooter, HomeHead, HomeHints } from "./ui/home.js";
import { Pet, PET_MIN_ROWS } from "./ui/pet.js";
import { Preview } from "./ui/preview.js";
import type { PromptBox } from "./ui/prompt.js";
import { Sidebar, SIDEBAR_WIDTH } from "./ui/sidebar.js";
import { Footer, Header, unusual, waitsForPerson } from "./ui/status.js";
import { paint } from "./ui/theme.js";
import { Transcript } from "./ui/transcript.js";

/** Columns below which the sidebar gives way to the chat. @provenance design */
const SIDEBAR_MIN_COLUMNS = 108;

/** Rows a prompt keeps on the smallest terminal: a line, the status and its edges. @provenance design */
const PROMPT_MIN_ROWS = 4;

const homeOf = (folder: string): string => folder.replace(os.homedir(), "~");

/** The prompt, or what the runtime asks in its place. */
function promptPlace(app: App, prompt: PromptBox, shrink: number) {
  const asks = () => app.boxes.docked() !== null;
  const place = { basis: "auto" as const, shrink, minSize: PROMPT_MIN_ROWS };
  return [
    { ...place, component: prompt, visible: () => !asks() },
    { ...place, component: new Dock(app.boxes), visible: asks }
  ];
}

/** Everything of an empty chat but its prompt, which both screens share. */
function startScreen(session: Session, prompt: PromptBox): VStack {
  const { app } = session;
  const preview = previewOf(app);
  const source = {
    view: () => app.view(),
    rows: () => app.rows(),
    greeting: () => session.greeting,
    folder: () => homeOf(app.folder),
    version: RELEASE_VERSION,
    mcpFailing: () => session.mcpFailing,
    pictures: () => app.pictures,
    covered: () => app.hasOverlay(),
    preview: (width: number, indent: number) => preview.render(width, indent),
    notice: () => app.notice ?? (unusual({ view: () => app.view(), shared }) || null)
  };
  const shared = () => app.sharedChat;
  return new VStack([
    { component: new HomeHead(source), basis: "auto", shrink: 1 },
    ...promptPlace(app, prompt, 0),
    { component: new HomeHints(source), basis: "auto", shrink: 1 },
    { component: new Spacer(0), basis: 0, grow: 1 },
    { component: new HomeFooter(source), basis: "auto", shrink: 0 }
  ]);
}

const showsPictures = (app: App): boolean =>
  app.pictures !== null && app.rows() >= PET_MIN_ROWS && app.boxes.docked() === null;

/** The picture that goes with the message, wherever the prompt stands. */
const previewOf = (app: App): Preview =>
  new Preview(
    () => (showsPictures(app) ? app.pictures : null),
    () => app.draft.picture(),
    () => app.hasOverlay()
  );

/** Above the prompt of a chat: that picture, else the desk pet. */
function pictures({ app }: Session) {
  const preview = previewOf(app);
  const pet = new Pet({
    protocol: app.pictures,
    mood: () => app.view().stream.scalars.companionMood,
    covered: () => app.hasOverlay(),
    redraw: () => app.refresh()
  });
  const place = { basis: "auto" as const, shrink: 0 };
  return [
    { ...place, component: preview, visible: () => preview.shows() },
    {
      ...place,
      component: pet,
      visible: () => showsPictures(app) && app.petWanted && !preview.shows()
    }
  ];
}

function transcript(session: Session, hold: () => void): Transcript {
  const { app } = session;
  const chat = () => app.view().focusedSessionId ?? "";
  return new Transcript({
    view: () => app.view(),
    folds: app.folds,
    waiting: () => waitsForPerson(app.view()),
    details: (id) => app.store.fetchMessageDetails(chat(), id, detailFetcher(app)),
    turn: (id) => app.store.fetchTurnDetails(chat(), id, detailFetcher(app)),
    openAgent: (id) => openSubAgent(app, id),
    redraw: () => app.refresh(),
    hold
  });
}

/** The chat's columns; what no part of them takes of the pointer means it left the transcript. */
class ChatScreen extends HStack {
  onPointer: () => void = () => {};

  override handleMouse(event: TuiMouseEvent): undefined {
    if (event.type === "move") this.onPointer();
    return undefined;
  }
}

function conversation(session: Session, prompt: PromptBox): HStack {
  const { app } = session;
  const columns = () => app.tui.terminal.columns;
  const airy = () => app.rows() >= AIRY_ROWS;
  const sidebarShown = () => app.sidebarWanted && columns() >= SIDEBAR_MIN_COLUMNS;
  const place = {
    view: () => app.view(),
    title: () => session.title,
    folder: () => homeOf(app.folder)
  };
  const status = {
    ...place,
    notice: () => app.notice,
    shared: () => app.sharedChat,
    runningSince: () => session.runningSince,
    asking: () => app.boxes.docked() !== null,
    sidebarShown,
    scrolledUp: () => !scroll.isFollowingEnd
  };
  const messages = transcript(session, () =>
    scroll.scrollTo(scroll.scrollTop, { disableFollow: true })
  );
  const scroll: ScrollView = new ScrollView(messages, {
    follow: "end",
    primary: true,
    scrollbar: "auto",
    scrollbarThumbStyle: paint.muted,
    scrollbarTrackStyle: paint.faint
  });
  const chat = new VStack([
    { component: new Blank(1), basis: 1, shrink: 0, visible: airy },
    { component: new Header(status), basis: "auto", shrink: 0, visible: () => !sidebarShown() },
    { component: scroll, basis: 0, grow: 1, minSize: 3 },
    ...pictures(session),
    ...promptPlace(app, prompt, 1),
    { component: new Footer(status), basis: "auto", shrink: 0 },
    { component: new Blank(1), basis: 1, shrink: 0, visible: airy }
  ]);
  const sidebar = new Sidebar({
    ...place,
    unusual: () => unusual(status),
    rows: () => app.rows(),
    // The chat already shows the agents of the turn that waits for them.
    agents: () => runs(app).filter(({ agentId }) => !messages.showsAgent(agentId)),
    openAgent: (id) => openSubAgent(app, id),
    redraw: () => app.refresh()
  });
  const side = new ScrollView(sidebar);
  const wide = () => columns() >= AIRY_COLUMNS;
  const edge = () => ({ component: new Blank(), basis: EDGE, grow: 1, shrink: 0 });
  const extra = () => ({ component: new Blank(), basis: EDGE, shrink: 0, visible: wide });
  const screen = new ChatScreen([
    edge(),
    extra(),
    { component: chat, basis: COLUMN_MAX, shrink: 1, minSize: 20 },
    extra(),
    edge(),
    { component: side, basis: SIDEBAR_WIDTH, shrink: 0, visible: sidebarShown }
  ]);
  screen.onPointer = () => messages.leave();
  return screen;
}

export function layout(session: Session, prompt: PromptBox): void {
  const { app } = session;
  const empty = () => isEmptyChat(app);
  (app.tui as TuiAltScreen).setLayoutRoot(
    new VStack([
      { component: startScreen(session, prompt), basis: 0, grow: 1, visible: empty },
      { component: conversation(session, prompt), basis: 0, grow: 1, visible: () => !empty() }
    ])
  );
}
