/**
 * Accessibility audit for rendered trees: names, roles, labels and focus
 * order, without an external engine. `auditAccessibility` returns the
 * violations; `assertAccessible` throws when there are any. Every interactive
 * or named-landmark element must expose an accessible name, ARIA references
 * must resolve, and hidden subtrees must not hold focusable controls.
 */

const INTERACTIVE = "button, input, textarea, select, a[href], summary, [contenteditable='true']";
const NAMED_ROLES = new Set([
  "button",
  "link",
  "checkbox",
  "radio",
  "switch",
  "tab",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "slider",
  "spinbutton",
  "searchbox",
  "textbox",
  "combobox",
  "listbox",
  "radiogroup",
  "dialog",
  "alertdialog",
  "region",
  "img",
  "tablist",
  "tree",
  "treeitem",
  "group",
  "toolbar",
  "menu"
]);
/** Roles that are valid ARIA but name-optional or structural. */
const OTHER_ROLES = new Set([
  "presentation",
  "none",
  "separator",
  "status",
  "alert",
  "log",
  "note",
  "list",
  "listitem",
  "tabpanel",
  "progressbar",
  "article",
  "main",
  "navigation",
  "complementary",
  "banner",
  "contentinfo",
  "form",
  "search",
  "heading",
  "table",
  "row",
  "cell",
  "columnheader",
  "rowheader",
  "grid",
  "gridcell",
  "rowgroup",
  "figure",
  "tooltip",
  "timer",
  "marquee",
  "meter",
  "scrollbar",
  "application",
  "document",
  "math",
  "feed",
  "directory",
  "term",
  "definition",
  "paragraph",
  "generic",
  "code",
  "emphasis",
  "strong",
  "caption",
  "blockquote",
  "treegrid"
]);

function byId(root: ParentNode, id: string): Element | null {
  const doc = root instanceof Document ? root : (root as Element).ownerDocument;
  return doc.getElementById(id);
}

function labelledByText(root: ParentNode, element: Element): string {
  const ids = (element.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
  return ids.map((id) => byId(root, id)?.textContent ?? "").join(" ");
}

/** Accessible name per the common subset of accname: aria, label, content, alt, title. */
export function accessibleName(root: ParentNode, element: Element): string {
  const aria = element.getAttribute("aria-label")?.trim();
  if (aria) return aria;
  const labelled = labelledByText(root, element).trim();
  if (labelled) return labelled;
  if (element instanceof HTMLInputElement && ["submit", "button", "reset"].includes(element.type)) {
    if (element.value.trim()) return element.value;
  }
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  ) {
    const fromLabels = Array.from(element.labels ?? [])
      .map((label) => label.textContent ?? "")
      .join(" ")
      .trim();
    if (fromLabels) return fromLabels;
  }
  if (element instanceof HTMLImageElement && element.alt.trim()) return element.alt;
  const svgTitle = element.querySelector("svg title")?.textContent?.trim();
  const contentImg = element.querySelector("img[alt], [role='img'][aria-label]");
  const content = (element.textContent ?? "").trim();
  if (content) return content;
  if (contentImg)
    return contentImg.getAttribute("alt") ?? contentImg.getAttribute("aria-label") ?? "";
  if (svgTitle) return svgTitle;
  const title = element.getAttribute("title")?.trim();
  if (title) return title;
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return element.getAttribute("placeholder")?.trim() ?? "";
  }
  return "";
}

function hiddenByAncestor(element: Element): boolean {
  return element.closest("[aria-hidden='true'], [hidden], [inert]") !== null;
}

function describe(element: Element): string {
  const role = element.getAttribute("role");
  return `${element.tagName.toLowerCase()}${role ? `[role=${role}]` : ""}`;
}

export interface A11yOptions {
  /** Interactive elements allowed to stay unnamed (never needed so far). */
  allow?: readonly string[];
}

/** Collect every accessibility violation under `root`. */
export function auditAccessibility(root: ParentNode, scope = "test"): string[] {
  const issues: string[] = [];
  const visit = (message: string): void => void issues.push(`[${scope}] ${message}`);

  for (const control of Array.from(root.querySelectorAll(INTERACTIVE))) {
    if (hiddenByAncestor(control)) continue;
    if (control instanceof HTMLInputElement && control.type === "hidden") continue;
    if (control.getAttribute("role") === "presentation" || control.getAttribute("role") === "none")
      continue;
    if (accessibleName(root, control).length === 0) visit(`unnamed control ${describe(control)}`);
  }

  for (const el of Array.from(root.querySelectorAll("[role]"))) {
    if (hiddenByAncestor(el)) continue;
    for (const role of (el.getAttribute("role") ?? "").split(/\s+/).filter(Boolean)) {
      if (!NAMED_ROLES.has(role) && !OTHER_ROLES.has(role)) visit(`unknown role "${role}"`);
    }
    const role = (el.getAttribute("role") ?? "").split(/\s+/)[0] ?? "";
    if (
      NAMED_ROLES.has(role) &&
      !el.matches(INTERACTIVE) &&
      role !== "group" &&
      accessibleName(root, el).length === 0
    ) {
      visit(`role ${role} without a name`);
    }
  }

  for (const section of Array.from(root.querySelectorAll("section"))) {
    if (hiddenByAncestor(section)) continue;
    // A section is a landmark only when named; an unnamed one is plain markup.
    if (section.hasAttribute("aria-label") && !section.getAttribute("aria-label")?.trim()) {
      visit("section with empty aria-label");
    }
  }

  for (const image of Array.from(root.querySelectorAll("img"))) {
    if (hiddenByAncestor(image) || image.getAttribute("role") === "presentation") continue;
    if (!image.hasAttribute("alt")) visit("img without alt");
  }

  for (const attr of ["aria-labelledby", "aria-controls", "aria-describedby"]) {
    for (const el of Array.from(root.querySelectorAll(`[${attr}]`))) {
      for (const id of (el.getAttribute(attr) ?? "").split(/\s+/).filter(Boolean)) {
        // aria-controls may point at a not-yet-rendered popup while collapsed.
        if (attr === "aria-controls" && el.getAttribute("aria-expanded") !== "true") continue;
        if (!byId(root, id)) visit(`${describe(el)} ${attr} references missing #${id}`);
      }
    }
  }

  const seen = new Set<string>();
  for (const el of Array.from(root.querySelectorAll("[id]"))) {
    if (seen.has(el.id)) visit(`duplicate id #${el.id}`);
    seen.add(el.id);
  }

  for (const hidden of Array.from(root.querySelectorAll("[aria-hidden='true']"))) {
    const focusable = hidden.querySelector(`${INTERACTIVE}, [tabindex]:not([tabindex^='-'])`);
    const self = hidden.matches(INTERACTIVE) ? hidden : focusable;
    if (self && !self.hasAttribute("disabled") && self.getAttribute("tabindex") !== "-1") {
      visit(`focusable ${describe(self)} inside aria-hidden`);
    }
  }

  for (const el of Array.from(root.querySelectorAll("[tabindex]"))) {
    if (Number(el.getAttribute("tabindex")) > 0) visit(`positive tabindex on ${describe(el)}`);
  }

  for (const dialog of Array.from(root.querySelectorAll("[aria-modal='true']"))) {
    if (!dialog.matches("[role='dialog'], [role='alertdialog'], dialog")) {
      visit("aria-modal on a non-dialog");
    }
  }

  return issues;
}

/** Throw when the audit finds anything under `root`. */
export function assertAccessible(root: ParentNode, scope = "test"): void {
  const issues = auditAccessibility(root, scope);
  if (issues.length > 0) throw new Error(issues.join("\n"));
}

/** Kept for existing call sites: the name check alone. */
export function assertNamedControls(root: ParentNode, scope = "test"): void {
  const unnamed = auditAccessibility(root, scope).filter((issue) => issue.includes("unnamed"));
  if (unnamed.length > 0) throw new Error(unnamed.join("\n"));
}

/** `aria-live`/status/alert regions currently present, with their politeness. */
export function liveRegions(root: ParentNode): Array<{ politeness: string; text: string }> {
  return Array.from(
    root.querySelectorAll("[aria-live], [role='status'], [role='alert'], [role='log']")
  )
    .filter((el) => !hiddenByAncestor(el))
    .map((el) => {
      const explicit = el.getAttribute("aria-live");
      const role = el.getAttribute("role");
      const politeness =
        explicit ??
        (role === "alert" ? "assertive" : role === "status" || role === "log" ? "polite" : "off");
      return { politeness, text: (el.textContent ?? "").trim() };
    });
}
