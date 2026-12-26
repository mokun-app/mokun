/**
 * Resolve `template: ref` for the Office creators through the READ grants.
 * The ref is kept in the spec so append /
 * patch re-renders keep the same template.
 */

import {
  isTemplatePath,
  readTemplateParts,
  type TemplateParts
} from "../../office-edit/template-theme.js";
import { tryResolveGrantedReadPath, type GrantPathContext } from "../../sandbox-roots.js";

export type OfficeTemplateResolution =
  { ref?: string; parts?: TemplateParts; abs?: string } | { error: string };

export async function resolveOfficeTemplate(
  requested: unknown,
  fromSpec: string | undefined,
  ctx: GrantPathContext
): Promise<OfficeTemplateResolution> {
  const ref = typeof requested === "string" && requested.trim() ? requested.trim() : fromSpec;
  if (!ref) return {};
  if (!isTemplatePath(ref)) {
    return {
      error: `template must be a Word/PowerPoint/Excel file or template (.docx/.dotx, .pptx/.potx, .xlsx/.xltx): ${ref}`
    };
  }
  const abs = tryResolveGrantedReadPath(ref, ctx, { mustExist: true });
  if (!abs)
    return { error: `template not found or outside the folders granted to this chat: ${ref}` };
  return { ref, abs, parts: await readTemplateParts(abs) };
}
