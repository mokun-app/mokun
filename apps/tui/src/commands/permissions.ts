/** Permission rules and the standing grants ("Always allow …" answers), in one list. */

import os from "node:os";

import {
  isPermissionRuleRemovable,
  PERMISSION_RULE_DECISIONS,
  readPermissionRules,
  type PermissionRulesView,
  type PermissionRuleSource,
  type PermissionRuleView
} from "../../../tauri-gui/src/domain/permission-rules.js";
import {
  cleanupReason,
  readStandingGrants,
  standingGrantDetail,
  standingGrantRef,
  standingGrantTitle,
  type StandingGrant,
  type StandingGrantKind
} from "../../../tauri-gui/src/domain/standing-grants.js";
import { unknownErrorMessage } from "../../../tauri-gui/src/domain/unknown-error.js";

import type { App } from "../app.js";
import { forDisplay, original } from "../runtime/sanitize.js";
import type { ListItem } from "../ui/panel.js";

/** Where a rule counts, said without the runtime's layer names. */
const LAYER_WORDS: Readonly<Record<PermissionRuleSource, string>> = {
  managed: "set by your organization",
  user: "every project, your settings",
  project: "this project, shared in the repository",
  local: "this project, only on this computer",
  "claude-import": "from Claude Code",
  session: "this session only"
};

const KIND_WORDS: Readonly<Record<StandingGrantKind, string>> = {
  command: "command",
  folder: "folder",
  host: "server",
  credential: "credential",
  connectorTool: "connector tool",
  site: "website"
};

const PLACES = [
  { section: "Always allowed in this project", scope: "project" },
  { section: "Always allowed in every project", scope: "global" }
] as const;

interface Entry {
  item: ListItem;
  /** Absent for what cannot be removed here. */
  remove?: { title: string; lead: string[]; run: () => Promise<unknown> };
}

function ruleEntry(app: App, view: PermissionRulesView, rule: PermissionRuleView): Entry {
  const where = LAYER_WORDS[rule.source];
  const label = `${rule.decision.padEnd(5)} ${rule.raw}`;
  const item = { section: "Rules", label, hint: where };
  if (!isPermissionRuleRemovable(view, rule)) return { item };
  const { source, decision, raw } = original(rule);
  return {
    item,
    remove: {
      title: "Remove rule",
      lead: [label, where],
      run: () => app.call("removePermissionRule", { layer: source, decision, rule: raw })
    }
  };
}

function grantEntry(app: App, grant: StandingGrant, place: (typeof PLACES)[number]): Entry {
  const title = standingGrantTitle(grant, os.homedir());
  const about = [KIND_WORDS[grant.kind], standingGrantDetail(grant), cleanupReason(grant)]
    .filter(Boolean)
    .join(" · ");
  const params = {
    scope: place.scope,
    ...(place.scope === "project" ? { workspaceRoot: app.folder } : {})
  };
  return {
    item: { section: place.section, label: title, hint: about },
    remove: {
      title: "Stop always allowing",
      lead: [title, place.section],
      run: () =>
        app.call("revokeStandingGrants", {
          ...params,
          grants: [standingGrantRef(original(grant))]
        })
    }
  };
}

async function grantsOf(app: App, place: (typeof PLACES)[number]): Promise<Entry[]> {
  const result = await app.call("listStandingGrants", {
    scope: place.scope,
    ...(place.scope === "project" ? { workspaceRoot: app.folder } : {})
  });
  const { grants } = forDisplay(readStandingGrants(original(result)));
  return grants.map((grant) => grantEntry(app, grant, place));
}

/** The grants of both places; a runtime that cannot list them says so above the rules. */
async function allGrants(app: App): Promise<{ entries: Entry[]; error: string[] }> {
  try {
    const lists = await Promise.all(PLACES.map((place) => grantsOf(app, place)));
    return { entries: lists.flat(), error: [] };
  } catch (error) {
    const reason = unknownErrorMessage(error);
    return { entries: [], error: [`The "always allow" answers cannot be listed: ${reason}`] };
  }
}

function addRule(app: App, view: PermissionRulesView): void {
  const ask = (decision: string, layer: PermissionRuleSource) =>
    app.ask(
      `New ${decision} rule · ${LAYER_WORDS[layer]}`,
      ["For example: Bash(npm test:*)"],
      (rule) =>
        app.attempt(async () => {
          await app.call("addPermissionRule", { layer, decision, rule });
          await permissions(app);
        })
    );
  // A file in the project cannot allow anything, so this is kept where the asks keep "always".
  const allowHere = () => {
    app.closeAll();
    app.ask(
      "Always allow which command in this project?",
      ["Its beginning is enough, for example: npm test"],
      (command) =>
        app.attempt(async () => {
          await app.call("addAllowedCommands", {
            prefixes: [command],
            scope: "project",
            workspaceRoot: app.folder
          });
          await permissions(app);
        })
    );
  };
  const layers = view.editableLayers.flatMap((layer) =>
    PERMISSION_RULE_DECISIONS.filter((decision) => decision !== "allow" || layer.allowHonored).map(
      (decision) => ({
        label: decision,
        hint: LAYER_WORDS[layer.source],
        run: () => {
          app.closeAll();
          ask(decision, layer.source);
        }
      })
    )
  );
  const here = { label: "allow", hint: "this project, a command", run: allowHere };
  app.list({ title: "Add rule", items: [here, ...layers] });
}

function removeEntry(app: App, entry: Entry): void {
  const { remove } = entry;
  if (!remove) return app.say("That rule is not removed here");
  app.confirm(remove.title, remove.lead, () => {
    app.closeAll();
    app.attempt(async () => {
      await remove.run();
      await permissions(app);
    });
  });
}

export async function permissions(app: App): Promise<void> {
  // Read from what the runtime sent: a rule is removed by its exact text.
  const view = forDisplay(readPermissionRules(original(await app.call("getPermissionRules"))));
  const grants = await allGrants(app);
  // A website the user allowed is a grant too, and is listed with those.
  const rules = view.rules.filter((rule) => !rule.site);
  const entries = [...rules.map((rule) => ruleEntry(app, view, rule)), ...grants.entries];
  app.list({
    title: "Permissions",
    empty: "No rules · ctrl+n to add",
    lead: [...view.errors, ...grants.error],
    items: entries.map(({ item }) => item),
    keys: [
      { key: "ctrl+n", label: "add rule", run: () => addRule(app, view), always: true },
      {
        key: "ctrl+d",
        label: "remove",
        run: (_item, index) => removeEntry(app, entries[index]!)
      }
    ]
  });
}
