/**
 * Whether the agent is acting on the pane right now (`BrowserPaneState.agentActing`):
 * a page action or read of the agent is queued or running. Nested and
 * concurrent work counts; the state is announced on the first start and the
 * last finish.
 */

export class BrowserPaneAgentActivity {
  private busy = 0;

  constructor(private readonly onChange: () => void) {}

  get acting(): boolean {
    return this.busy > 0;
  }

  async track<T>(work: () => Promise<T>): Promise<T> {
    this.busy += 1;
    if (this.busy === 1) this.onChange();
    try {
      return await work();
    } finally {
      this.busy -= 1;
      if (this.busy === 0) this.onChange();
    }
  }
}
