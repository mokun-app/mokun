/**
 * The notices over a conversation, top to bottom: the Agents-editor run strip,
 * the runtime connection (or a transcript still loading), a setup the
 * surface needs before it can work, and the last runtime error.
 */

import type { JSX, ReactNode } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { NoticeCard } from "../interactions/NoticeCard.js";
import { RuntimeErrorBanner } from "../interactions/RuntimeErrorBanner.js";
import { EditorRunBanner, type EditorRunBannerPort } from "./EditorRunBanner.js";
import { RuntimeConnectionState, type ConnectionNoticeState } from "./RuntimeConnectionState.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ChatBannersProps {
  mode: ThemeMode;
  editorRun: EditorRunBannerPort | null | undefined;
  connection: ConnectionNoticeState;
  /** A conversation is on screen; without one a lost connection fills the page instead. */
  showTimeline: boolean;
  canRetry: boolean;
  needsFreshSnapshot: boolean;
  setupNotice: ReactNode;
  lastRuntimeError: Parameters<typeof RuntimeErrorBanner>[0]["error"];
  onDismissError: () => void;
}

export function ChatBanners(props: ChatBannersProps): JSX.Element {
  const { mode, connection } = props;
  const connectionDown = connection.notice !== null;
  return (
    <>
      {props.editorRun ? <EditorRunBanner mode={mode} banner={props.editorRun} /> : null}
      {connectionDown && props.showTimeline ? (
        <RuntimeConnectionState
          mode={mode}
          state={connection}
          layout="banner"
          canRetry={props.canRetry}
        />
      ) : props.needsFreshSnapshot && !connectionDown ? (
        <NoticeCard mode={mode} tone="warning" role="status" glyph="arrows-clockwise">
          {uiText("chat.view.reconnecting")}
        </NoticeCard>
      ) : null}
      {props.setupNotice}
      <RuntimeErrorBanner
        mode={mode}
        error={props.lastRuntimeError}
        onDismiss={props.onDismissError}
      />
    </>
  );
}
