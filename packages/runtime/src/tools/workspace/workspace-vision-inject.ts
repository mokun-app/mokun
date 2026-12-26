import {
  DEFAULT_IMAGE_BUDGET_POLICY,
  type ImageAttachment,
  type ImageBudgetPolicy
} from "../../image/types.js";
import type { ProviderMessage } from "../../provider/openai-provider-types.js";
import { selectImagePayloadCandidates } from "../../image/image-payload-builder.js";
import { parseToolVisionMarker } from "../tool-result-vision.js";

export interface WorkspaceVisionInjectDeps {
  resolveAttachments?: (ids: string[]) => Promise<ImageAttachment[]>;
  /** The run's history: where the image turn and its attachments go. */
  history: {
    getImagePolicy(): ImageBudgetPolicy | undefined;
    addMessage(message: ProviderMessage): void;
    addAttachments(attachments: ImageAttachment[]): void;
  };
  /**
   * When false, keep screenshot paths in tool JSON only — do not inject
   * multimodal user turns. Catalog may still say the family supports vision;
   * pass the *effective* serving result from `resolveEffectiveVisionSupport`.
   */
  supportsVision?: boolean;
}

export interface WorkspaceVisionInjectResult {
  injectedCount: number;
  paths: string[];
  skippedForTextOnlyServing?: boolean;
}

/** Only a validation of an animation page attaches a picture, so the frontdoor shares the legacy heading. */
const FILM_HEADING = {
  tag: "[Workspace vision]",
  line: "The film contact sheet from the artifact validation is attached below for visual inspection:"
};

/** Tools whose MOKUN_TOOL_VISION markers become an image turn, with its heading. */
const VISION_TOOL_HEADINGS: Readonly<Record<string, { tag: string; line: string }>> = {
  workspace_read: {
    tag: "[Workspace vision]",
    line: "Images from workspace_read are attached below for visual inspection:"
  },
  workspace_browser_verify: {
    tag: "[Browser verify vision]",
    line: "Screenshots from workspace_browser_verify are attached below for visual inspection:"
  },
  validate_artifact: FILM_HEADING,
  artifact: FILM_HEADING,
  browser: {
    tag: "[Browser vision]",
    line: "Screenshots from the browser are attached below for visual inspection:"
  }
};

const MCP_VISION_HEADING = {
  tag: "[Tool vision]",
  line: "Images returned by a connected MCP tool are attached below for visual inspection:"
};

/** A bridged `mcp_<server>_<tool>` or a `call_mcp_tool` result carries the server's pictures. */
function visionHeading(toolName: string): { tag: string; line: string } | undefined {
  if (toolName.startsWith("mcp_") || toolName === "call_mcp_tool") return MCP_VISION_HEADING;
  return VISION_TOOL_HEADINGS[toolName];
}

/**
 * After workspace_read / workspace_browser_verify / artifact (validate) / browser / an MCP tool returns MOKUN_TOOL_VISION
 * markers, inject a synthetic user turn with embedded images so the next
 * provider request can see them.
 */
export async function injectWorkspaceVisionFromToolResults(
  results: Array<{ id: string; name: string; content: string }>,
  deps: WorkspaceVisionInjectDeps
): Promise<WorkspaceVisionInjectResult> {
  if (!deps.resolveAttachments) return { injectedCount: 0, paths: [] };

  const refsById = new Map<string, { path: string }>();
  for (const result of results) {
    if (!visionHeading(result.name)) continue;
    for (const ref of parseToolVisionMarker(result.content).refs) {
      refsById.set(ref.id, { path: ref.path });
    }
  }
  if (refsById.size === 0) return { injectedCount: 0, paths: [] };

  // Serving learned text-only (no mmproj): do not attach — paths stay in the
  // stripped tool JSON for text inspection.
  if (deps.supportsVision === false) {
    return {
      injectedCount: 0,
      paths: [...refsById.values()].map((ref) => ref.path),
      skippedForTextOnlyServing: true
    };
  }

  const order = [...refsById.keys()];
  const resolved = (await deps.resolveAttachments(order)).sort(
    (a, b) => order.indexOf(a.id) - order.indexOf(b.id)
  );
  if (resolved.length === 0) return { injectedCount: 0, paths: [] };

  // Same selection the request render applies, so the turn names exactly the
  // images the model receives and says which ones were left out.
  const { attachments, issues } = selectImagePayloadCandidates({
    attachments: resolved,
    policy: deps.history.getImagePolicy() ?? DEFAULT_IMAGE_BUDGET_POLICY
  });
  if (attachments.length === 0) return { injectedCount: 0, paths: [] };

  const paths = attachments.map((a) => a.originalPath);
  const source = results.find(
    (r) => visionHeading(r.name) && parseToolVisionMarker(r.content).refs.length > 0
  )?.name;
  const heading =
    (source ? visionHeading(source) : undefined) ?? VISION_TOOL_HEADINGS.workspace_read!;
  deps.history.addMessage({
    role: "user",
    content: [
      heading.tag,
      heading.line,
      ...paths.map((p) => `- ${p}`),
      ...(issues.length > 0
        ? ["", "Not attached:", ...issues.map((issue) => `- ${issue.message}`)]
        : []),
      "",
      "Analyze them directly for layout, slides, screenshots, or QA issues.",
      "Do not open Playwright, file:// URLs, or a local file server just to view these workspace files."
    ].join("\n")
  });
  deps.history.addAttachments(attachments);

  return { injectedCount: attachments.length, paths };
}
