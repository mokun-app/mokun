/**
 * Dev-only page for looking at the ⌘K search palette's filter row: vite dev
 * serves `/dev-harness/search.html`; the production build only takes
 * `index.html`, so this never ships. Query: `theme=light|dark`,
 * `scope=all|workspace|archived`, `workspace=<name>`, `counts=big|mid|none`,
 * `inventory=full|projects|fresh` (what exists: everything, projects but no
 * archive, only the chat space), `uiLocale=<tag>` (dev catalog preview). Invented data; the actions are stubs.
 */

import { useState } from "react";
import { createRoot } from "react-dom/client";
import { SearchPalette } from "../src/features/search/SearchPalette.js";
import type { SearchKind, SearchScope } from "../src/features/search/search-palette-model.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const startScope = (params.get("scope") ?? "all") as SearchScope;
const workspace = params.get("workspace") ?? "Garden planning";
const INVENTORIES = {
  full: {
    scopes: ["all", "workspace", "archived"],
    kinds: ["all", "chat", "project", "artifact"]
  },
  projects: { scopes: ["all", "workspace"], kinds: ["all", "chat", "project", "artifact"] },
  fresh: { scopes: ["workspace"], kinds: [] }
} satisfies Record<string, { scopes: SearchScope[]; kinds: SearchKind[] }>;
const inventory =
  INVENTORIES[(params.get("inventory") ?? "full") as keyof typeof INVENTORIES] ?? INVENTORIES.full;
const countSet = params.get("counts") ?? "big";

document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;

const COUNTS = {
  big: {
    chat: { count: 1923, atLeast: false },
    project: { count: 364, atLeast: false },
    artifact: { count: 2704, atLeast: true }
  },
  mid: {
    chat: { count: 192, atLeast: false },
    project: { count: 36, atLeast: false },
    artifact: { count: 270, atLeast: false }
  }
};
const counts = COUNTS[countSet as keyof typeof COUNTS] ?? {};

function Harness() {
  const [scope, setScope] = useState<SearchScope>(startScope);
  const [kind, setKind] = useState<SearchKind>("all");
  return (
    <SearchPalette
      mode={mode}
      query="plan"
      onQueryChange={() => undefined}
      rows={[]}
      searching={false}
      error={null}
      scopes={inventory.scopes}
      kinds={inventory.kinds}
      scope={scope}
      workspaceLabel={workspace}
      onScopeChange={setScope}
      kind={kind}
      onKindChange={setKind}
      counts={counts}
      onChoose={() => undefined}
      onRestore={() => undefined}
      onArchive={() => undefined}
      onRun={() => undefined}
      onRetry={() => undefined}
      undo={null}
      onUndo={() => undefined}
      onUndoExpire={() => undefined}
      platform="macos"
      onClose={() => undefined}
    />
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
