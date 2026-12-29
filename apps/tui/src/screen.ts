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

import { detailFetcher } from "./commands/chat.js";
import { openSubAgent, runs } from "./commands/work.js";
import { isEmptyChat, type Session } from "./session.js";
import { AIRY_COLUMNS, AIRY_ROWS, Blank, COLUMN_MAX, EDGE } from "./ui/grid.js";
import { HomeFooter, HomeHead, HomeHints } from "./ui/home.js";
import { Pet, PET_MIN_ROWS } from "./ui/pet.js";
import type { PromptBox } from "./ui/prompt.js";
import { Sidebar, SIDEBAR_WIDTH } from "./ui/sidebar.js";
import { Footer, Header, unusual, waitsForPerson } from "./ui/status.js";
import { paint } from "./ui/theme.js";
import { Transcript } from "./ui/transcript.js";

/** Columns below which the sidebar gives way to the chat. @provenance design */
const SIDEBAR_MIN_COLUMNS = 108;

const homeOf = (folder: string): string => folder.replace(os.homedir(), "~");

/** Everything of an empty chat but its prompt, which both screens share. */
function startScreen(session: Session, prompt: PromptBox): VStack {
  const { app } = session;
  const source = {
    view: () => app.view(),
    rows: () => app.rows(),
    greeting: () => session.greeting,
    folder: () => homeOf(app.folder),
    version: RELEASE_VERSION,
    pictures: () => app.pictures,
    covered: () => app.hasOverlay(),
    notice: () => app.notice ?? (unusual({ view: () => app.view(), shared }) || null)
  };
  const shared = () => app.sharedChat;
  return new VStack([
    { component: new HomeHead(source), basis: "auto", shrink: 1 },
    { component: prompt, basis: "auto", shrink: 0 },
    { component: new HomeHints(source), basis: "auto", shrink: 1 },
    { component: new Spacer(0), basis: 0, grow: 1 },
    { component: new HomeFooter(source), basis: "auto", shrink: 0 }
  ]);
}

function pet(session: Session) {
  const { app } = session;
  return {
    component: new Pet({
      protocol: app.pictures,
      mood: () => app.view().stream.scalars.companionMood,
      redraw: () => app.refresh()
    }),
    basis: "auto" as const,
    shrink: 0,
    visible: () => app.petWanted && app.rows() >= PET_MIN_ROWS && app.pictures !== null
  };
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
    sidebarShown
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
    pet(session),
    { component: prompt, basis: "auto", shrink: 1, minSize: 4 },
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
