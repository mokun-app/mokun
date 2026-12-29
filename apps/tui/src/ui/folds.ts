/** What the reader opened: groups as the desktop client remembers them, and single steps in them. */

import { turnGroupExpansion } from "../../../tauri-gui/src/features/chat/turn-group-expansion.js";

export class Folds {
  /** Goes up with every change, for what was drawn before it. */
  revision = 0;
  private everything = false;
  /** Steps whose own state differs from `everything`. */
  private readonly turned = new Set<string>();

  /** Opens or shuts every group and step at once; what was chosen one by one is forgotten. */
  toggleAll(): void {
    this.revision += 1;
    this.everything = !this.everything;
    this.turned.clear();
    turnGroupExpansion.clear();
  }

  /** Shut until asked for, a failure too: its line says so, and thoughts stay out of the chat. */
  groupOpen(id: string, live: boolean): boolean {
    return turnGroupExpansion.choice(id, live) ?? this.everything;
  }

  turnGroup(id: string, open: boolean, live: boolean): void {
    this.revision += 1;
    turnGroupExpansion.rememberChoice(id, open, live);
  }

  stepOpen(id: string): boolean {
    return this.everything !== this.turned.has(id);
  }

  turnStep(id: string): void {
    this.revision += 1;
    if (!this.turned.delete(id)) this.turned.add(id);
  }
}
