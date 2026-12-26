import type { AgentState, StateListener } from "../../contracts/agent-state.js";
import { createInitialAgentState } from "./agent-store-initial-state.js";

/** The agent state and its listeners: every change is one updater, then one notification. */
export class ObservableAgentState {
  private state: AgentState;
  private listeners: Set<StateListener> = new Set();

  constructor(initialState: Partial<AgentState> = {}) {
    this.state = { ...createInitialAgentState(), ...initialState };
  }

  public getState(): AgentState {
    return this.state;
  }

  public setState(updater: (prev: AgentState) => AgentState): void {
    const nextState = updater(this.state);
    if (nextState !== this.state) {
      this.state = nextState;
      this.emit();
    }
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}
