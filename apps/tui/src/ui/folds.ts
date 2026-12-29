/** What the reader opened in one chat: groups, and single steps in them. */

export class Folds {
  /** Goes up with every change, for what was drawn before it. */
  revision = 0;
  private everything = false;
  /** Groups opened or shut one by one; `live` while the turn still worked on it. */
  private readonly groups = new Map<string, { open: boolean; live: boolean }>();
  /** Steps whose own state differs from `everything`. */
  private readonly turned = new Set<string>();

  /** Opens or shuts every group and step at once; what was chosen one by one is forgotten. */
  toggleAll(): void {
    this.revision += 1;
    this.everything = !this.everything;
    this.turned.clear();
    this.groups.clear();
  }

  /**
   * Shut until asked for, a failure too: its line says so, and thoughts stay out of the chat. What
   * was chosen while the group was live is over once it settles, as in the desktop client.
   */
  groupOpen(id: string, live: boolean): boolean {
    const choice = this.groups.get(id);
    return choice && (live || !choice.live) ? choice.open : this.everything;
  }

  turnGroup(id: string, open: boolean, live: boolean): void {
    this.revision += 1;
    this.groups.set(id, { open, live });
  }

  stepOpen(id: string): boolean {
    return this.everything !== this.turned.has(id);
  }

  turnStep(id: string): void {
    this.revision += 1;
    if (!this.turned.delete(id)) this.turned.add(id);
  }
}
