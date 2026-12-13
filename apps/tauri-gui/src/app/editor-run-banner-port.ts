/**
 * The banner of the displayed chat when it is a run the Agents editor started:
 * the decision is `domain/agent-editor-run-banner.ts`, "Back to editor" opens
 * that agent's editor.
 */

import type { SessionRunOrigin } from "../application/session-store.js";
import { editorRunBanner } from "../domain/agent-editor-run-banner.js";
import type { EditorRunBannerPort } from "../features/chat/EditorRunBanner.js";

export function editorRunPort(input: {
  origin: SessionRunOrigin | undefined;
  agentTitle: string | undefined;
  openAgentEditor: (name: string) => void;
}): EditorRunBannerPort | null {
  const banner = editorRunBanner(input);
  if (!banner) return null;
  return {
    kind: banner.kind,
    title: banner.title,
    onBack: () => input.openAgentEditor(banner.agent)
  };
}
