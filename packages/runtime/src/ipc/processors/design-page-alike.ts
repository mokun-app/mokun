/**
 * `listAlikeDesignElements`: which elements a change to all alike would reach on a page the preview
 * shows, asked before the change. A read; the write is `editDesignPage` with `alike`.
 */

import { readFile } from "node:fs/promises";

import { planAlikeChange } from "../../design/design-alike-elements.js";
import { designFailure, refusalFailure } from "../../design/design-error.js";
import { readEditRules } from "../../design/design-edits.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult } from "../protocol.js";
import { stringMap } from "./design-edit-parse.js";
import { isHtmlRef, resolveReviewPage } from "./design-page-access.js";

const handled = (result: unknown): IpcActionResult => ({ handled: true, result });

export async function listAlikeDesignElements(
  deps: IpcServerDeps,
  params: unknown
): Promise<IpcActionResult> {
  const args = isRecord(params) ? params : {};
  const props = args.props === undefined ? {} : stringMap(args.props);
  const previous = args.previous === undefined ? {} : stringMap(args.previous);
  if (!isHtmlRef(args.ref) || typeof args.selector !== "string" || !props || !previous) {
    return handled(designFailure("invalid_params"));
  }
  let html: string;
  try {
    const page = resolveReviewPage(deps, deps.store.getState().sessionId, args.ref);
    html = await readFile(page.abs, "utf8");
  } catch {
    return handled(designFailure("page_not_found"));
  }
  const plan = planAlikeChange(html, readEditRules(html), {
    selector: args.selector,
    props,
    previous
  });
  if (!plan.ok) return handled(refusalFailure(plan));
  return handled({
    success: true,
    selectors: plan.targets.map((target) => target.selector),
    kept: plan.kept,
    own: plan.own
  });
}
