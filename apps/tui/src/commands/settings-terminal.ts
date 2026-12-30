/** What this terminal alone decides, kept in its own file and not in the runtime's settings. */

import type { App } from "../app.js";
import { writePreferences } from "../runtime/preferences.js";
import type { ListItem } from "../ui/panel.js";
import { PET_MIN_ROWS } from "../ui/pet.js";
import { SIDEBAR_MIN_COLUMNS } from "../ui/sidebar.js";

const SECTION = "Terminal";

export function togglePet(app: App): void {
  if (!app.pictures) {
    return app.say("No pet here: it needs iTerm2, Ghostty, Kitty, WezTerm or Warp, outside tmux");
  }
  app.petWanted = !app.petWanted;
  writePreferences({ pet: app.petWanted });
  if (app.petWanted && app.rows() < PET_MIN_ROWS) {
    return app.say("The pet appears when the window is taller");
  }
  app.say(app.petWanted ? "The pet is here" : "The pet left");
}

export function toggleSidebar(app: App): void {
  app.sidebarWanted = !app.sidebarWanted;
  writePreferences({ sidebar: app.sidebarWanted });
  if (app.tui.terminal.columns < SIDEBAR_MIN_COLUMNS) {
    app.say(app.sidebarWanted ? "The sidebar appears when the window is wider" : "Sidebar off");
  }
  app.refresh();
}

export function terminalRows(app: App, redraw: () => void): ListItem[] {
  const row = (label: string, hint: string, detail: string, change: () => void): ListItem => {
    const run = () => {
      change();
      redraw();
    };
    return { section: SECTION, label, hint, detail, run, step: run };
  };
  const on = (value: boolean): string => (value ? "On" : "Off");
  return [
    row("Sidebar", on(app.sidebarWanted), "Plan, context and changes beside a wide chat.", () =>
      toggleSidebar(app)
    ),
    row(
      "Bell",
      on(app.notifyWanted),
      "Rings when a chat needs you or is done while you look elsewhere. “Notifications” below decides which events count.",
      () => {
        app.notifyWanted = !app.notifyWanted;
        writePreferences({ notify: app.notifyWanted });
      }
    ),
    row("Desk pet", on(app.petWanted), "On terminals that can show pictures.", () => togglePet(app))
  ];
}
