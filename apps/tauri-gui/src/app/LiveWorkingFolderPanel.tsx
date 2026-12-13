/**
 * The Folder tab with the live turn's file targets: the panel itself stays
 * presentational and this wrapper alone subscribes to the stream, so a step
 * that starts or settles re-renders the tab (the targets rarely change) while
 * the inspector element around it stays untouched.
 */

import type { JSX } from "react";
import { useChatSelector } from "../application/chat-store-hooks.js";
import type { ChatStoreView } from "../application/chat-store-view.js";
import { liveFileTargets, sameLiveFileTargets } from "../domain/working-folder-activity.js";
import {
  WorkingFolderPanel,
  type WorkingFolderPanelProps
} from "../features/inspector/WorkingFolderPanel.js";
import { useChatStore } from "./AppProviders.js";

const selectLiveTargets = (view: ChatStoreView) => liveFileTargets(view.stream.liveTurn);

export function LiveWorkingFolderPanel(
  props: Omit<WorkingFolderPanelProps, "liveTargets">
): JSX.Element {
  const liveTargets = useChatSelector(useChatStore(), selectLiveTargets, sameLiveFileTargets);
  return <WorkingFolderPanel {...props} liveTargets={liveTargets} />;
}
