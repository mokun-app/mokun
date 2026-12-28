/** The two screens: the start of an empty chat, and the running conversation. */

import os from "node:os";

import { HStack, ScrollView, Spacer, VStack, type TuiAltScreen } from "@earendil-works/pi-tui";

import { RELEASE_VERSION } from "../../../packages/runtime/src/contracts/release-version.js";

import { detailFetcher } from "./commands/chat.js";
import { isEmptyChat, type Session } from "./session.js";
import { HomeFooter, HomeHead, HomeHints } from "./ui/home.js";
import { Pet, PET_MIN_ROWS } from "./ui/pet.js";
import type { PromptBox } from "./ui/prompt.js";
import { Sidebar, SIDEBAR_WIDTH } from "./ui/sidebar.js";
import { Footer, Header, unusual } from "./ui/status.js";
import { paint } from "./ui/theme.js";
import { Transcript } from "./ui/transcript.js";

/** Columns below which the sidebar gives way to the chat. @provenance design */
const SIDEBAR_MIN_COLUMNS = 100;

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

function conversation(session: Session, prompt: PromptBox): VStack {
  const { app } = session;
  const sidebarShown = () => app.sidebarWanted && app.tui.terminal.columns >= SIDEBAR_MIN_COLUMNS;
  const status = {
    view: () => app.view(),
    folder: () => homeOf(app.folder),
    title: () => session.title,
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
    expanded: () => app.expanded
  });
  const chat = new ScrollView(transcript, {
    follow: "end",
    primary: true,
    scrollbar: "auto",
    scrollbarThumbStyle: paint.muted,
    scrollbarTrackStyle: paint.faint
  });
  const side = new ScrollView(new Sidebar({ view: () => app.view(), title: () => session.title }));
  const columns = new HStack(
    [
      { component: chat, basis: 0, grow: 1, minSize: 20 },
      { component: side, basis: SIDEBAR_WIDTH, shrink: 0, visible: sidebarShown }
    ],
    { gap: 1 }
  );
  return new VStack([
    { component: new Header(status), basis: "auto", shrink: 0 },
    { component: columns, basis: 0, grow: 1, minSize: 3 },
    pet(session),
    { component: prompt, basis: "auto", shrink: 1, minSize: 4 },
    { component: new Footer(status), basis: "auto", shrink: 0 }
  ]);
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
