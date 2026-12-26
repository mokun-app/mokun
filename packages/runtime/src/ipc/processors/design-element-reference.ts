/**
 * `admitDesignElementReference` — an element the user picked in a native page
 * view (the Design preview, or a chat page in the Canvas — the page agent's
 * `picked` message, relayed by the client) as a composer reference chip:
 * validated like a browser-pane pick (`parsePickedElement` — page data is
 * untrusted), described as an element of the page — a chat file ref, an
 * `@fs/` page of the chat's folders, or in a code session a workspace file named
 * by its workspace-relative path — resolved like the route serves it —
 * admitted through the attachment registry. No browser is driven; role and
 * name come from the page's ARIA attributes. One reference holds a whole
 * selection (`elements`), what the viewer shows (`view`, `design-view-state.ts`)
 * and the scope of an edit (`design-selection-context.ts`).
 */

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { resolveChatFileAcrossRoots } from "../../chat/chat-files.js";
import { designFailure } from "../../design/design-error.js";
import { SELECTION_MAX_ELEMENTS } from "../../design/design-edit-properties.js";
import {
  budgetSelection,
  selectionScope,
  selectionSlides
} from "../../design/design-selection-context.js";
import { formatDesignViewState, parseDesignViewState } from "../../design/design-view-state.js";
import { artifactFileScopeFor, resolveArtifactFile } from "../artifact-files.js";
import { readHtmlTitle } from "../../chat/chat-artifact-previews.js";
import { workspaceRefOf } from "../design-code-page.js";
import {
  formatPickedElementReference,
  pickedElementName
} from "../../tools/browser-pane/browser-pane-pick-reference.js";
import {
  parsePickedElement,
  pickedElementSelector,
  type PickedElement
} from "../../tools/browser-pane/browser-pane-picked-element.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult } from "../protocol.js";
import { admitPickedReference } from "./browser-pane-ipc.js";

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

/** Role and name come from the page's ARIA attributes, as the agent reports them. */
function ariaOf(raw: Record<string, unknown>): { role?: string; name?: string } {
  const role = text(raw.role);
  const name = text(raw.name);
  return { ...(role ? { role } : {}), ...(name ? { name } : {}) };
}

/**
 * The picks a request carries — `elements` (one or several; wins over the
 * single `element` of older clients), validated, at most `SELECTION_MAX_ELEMENTS`
 * — and how many more it named. The selector and label are derived from the
 * element, never taken from the client. Null when none survives.
 */
export function parsePickedSelection(
  args: Record<string, unknown>
): { picked: PickedElement[]; omitted: number } | null {
  const rawElements = Array.isArray(args.elements)
    ? args.elements
    : args.element !== undefined
      ? [args.element]
      : [];
  const picked: PickedElement[] = [];
  for (const raw of rawElements.slice(0, SELECTION_MAX_ELEMENTS)) {
    const entry = isRecord(raw) ? parsePickedElement(raw, ariaOf(raw)) : null;
    if (!entry) return null;
    picked.push(entry);
  }
  return picked.length === 0
    ? null
    : { picked, omitted: Math.max(0, rawElements.length - SELECTION_MAX_ELEMENTS) };
}

export async function admitDesignElementReference(
  deps: IpcServerDeps,
  params: unknown
): Promise<IpcActionResult> {
  const args = isRecord(params) ? params : {};
  const fail = (code: Parameters<typeof designFailure>[0]): IpcActionResult => ({
    handled: true,
    result: designFailure(code)
  });
  if (typeof args.ref !== "string" || !/\.html?$/i.test(args.ref)) return fail("invalid_params");
  const selection = parsePickedSelection(args);
  if (!selection) return fail("invalid_params");
  const { picked, omitted } = selection;
  const sessionId = deps.store.getState().sessionId;
  const scope = artifactFileScopeFor(deps, sessionId);
  // A session without chat project roots is a code session: its page is named by its workspace path.
  const codeSession = scope.projectRoots.length === 0;
  let page: { ref: string; abs: string };
  try {
    const abs = resolveArtifactFile(scope, sessionId, args.ref);
    page = {
      ref:
        chatRefOf(scope.projectRoots, sessionId, abs) ??
        (codeSession ? workspaceRefOf(deps, sessionId, abs) : null) ??
        abs,
      abs
    };
  } catch (error) {
    noteSuppressedError("design-element-reference.resolve", error, "probe");
    return fail("page_not_found");
  }
  const surface = codeSession
    ? "code-viewer"
    : args.surface === "canvas"
      ? "canvas"
      : "design-preview";
  const source = readPageSource(page.abs);
  const [first, ...others] = budgetSelection(
    picked,
    source,
    deps.store.getState().maxContextTokens
  );
  const slides =
    source === null
      ? []
      : selectionSlides(
          source,
          picked
            .filter((member) => !member.shadow && !member.frameUrl)
            .map((member) => pickedElementSelector(member.path))
        );
  const view = formatDesignViewState(parseDesignViewState(args.view));
  const scopeText = selectionScope(surface, picked.length);
  const reference = formatPickedElementReference(
    first!,
    {
      url: pathToFileURL(page.abs).href,
      title: readHtmlTitle(page.abs) ?? "",
      file: { ref: page.ref, abs: page.abs }
    },
    surface,
    {
      others,
      omitted,
      ...(slides.length > 0 ? { slides } : {}),
      ...(view ? { view } : {}),
      ...(scopeText ? { scope: scopeText } : {}),
      // The client's `label` is its localized word for an element that shows no text.
      name: pickedElementName(first!, text(args.label))
    }
  );
  return { handled: true, result: await admitPickedReference(deps, reference) };
}

/** The page file's source, or null when it cannot be read (the live DOM's markup stays). */
function readPageSource(abs: string): string | null {
  try {
    return readFileSync(abs, "utf8");
  } catch (error) {
    noteSuppressedError("design-element-reference.read-page", error, "probe");
    return null;
  }
}

/** A chat file's ref (`artifacts/…`, `library/…`); null for a file of the chat's other folders. */
function chatRefOf(roots: readonly string[], sessionId: string, abs: string): string | null {
  if (roots.length === 0) return null;
  try {
    return resolveChatFileAcrossRoots(roots, sessionId, abs).ref;
  } catch (error) {
    noteSuppressedError("design-element-reference.chatRefOf", error, "probe");
    return null;
  }
}
