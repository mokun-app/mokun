/** The hooks of the open project: what runs on its own, allowing what is new, and the switches. */

import {
  canSwitchHooks,
  hookMoment,
  hookSourceNote,
  hookSourceTitle,
  readProjectHooksPayload,
  type ProjectHook,
  type ProjectHookSource
} from "../../../tauri-gui/src/domain/project-hooks.js";

import type { App } from "../app.js";
import { forDisplay, original } from "../runtime/sanitize.js";

interface Row {
  source: ProjectHookSource;
  hook: ProjectHook;
}

function stateOf({ source, hook }: Row, projectOn: boolean): string {
  if (source.state !== "trusted") return "not allowed";
  if (!canSwitchHooks(source)) return "on";
  return hook.on && projectOn ? "on" : "off";
}

/** Asks with every command in full: that is what the yes is about. */
function allow(app: App, source: ProjectHookSource): void {
  const { id, hash } = original(source);
  if (!hash) return app.say("These hooks are allowed already");
  const lines = source.hooks.map(({ event, command }) => `${hookMoment(event)}: ${command}`);
  app.confirm(`Allow hooks · ${hookSourceTitle(source)}`, [source.path, ...lines], () =>
    answer(app, "trustHookSource", { sourceId: id, hash })
  );
}

function answer(app: App, method: string, params: Record<string, unknown>): void {
  app.closeAll();
  app.attempt(async () => {
    await app.call(method, params);
    await hooks(app);
  });
}

export async function hooks(app: App): Promise<void> {
  const payload = forDisplay(readProjectHooksPayload(original(await app.call("getProjectHooks"))));
  const { enabled, sources, skipped } = payload;
  const rows = sources.flatMap((source) => source.hooks.map((hook): Row => ({ source, hook })));
  const turn = ({ source, hook }: Row): void => {
    if (source.state !== "trusted") return allow(app, source);
    if (!canSwitchHooks(source)) return app.say("Your organization decides about this one");
    if (!enabled) return app.say("All hooks are off here · ctrl+o turns them on");
    answer(app, "switchProjectHook", { hookId: hook.id, on: !hook.on });
  };
  app.list({
    title: "Hooks",
    empty: `This project has no hooks · ${payload.path}`,
    lead: [
      ...(enabled ? [] : ["All hooks are off in this project"]),
      ...(skipped.length > 0 ? [`Not supported, so never run: ${skipped.join(", ")}`] : [])
    ],
    items: rows.map((row) => ({
      section: [hookSourceTitle(row.source), hookSourceNote(row.source)]
        .filter(Boolean)
        .join(" · "),
      label: `${stateOf(row, enabled).padEnd(3)} ${row.hook.command}`,
      hint: [hookMoment(row.hook.event), row.hook.matcher].filter(Boolean).join(" · "),
      run: () => turn(row)
    })),
    keys: [
      {
        key: "ctrl+o",
        label: enabled ? "all off" : "all on",
        always: true,
        run: () => answer(app, "switchProjectHook", { on: !enabled })
      }
    ]
  });
}
