/** Structured obligation class — NOT inferred from content. */
export type TodoKind = "work" | "verify_project" | "verify_runtime";

export type TodoStatus = "pending" | "in_progress" | "completed" | "cancelled";

export interface TodoItem {
  id: string;
  content: string;
  status: TodoStatus;
  /** Default when omitted: work. Never regex-backfill from content in production. */
  kind?: TodoKind;
  /**
   * Ask/submit obligation epoch. Prior-epoch todos stay visible but do not
   * block Done or appear in the task-tracker / resume mandate
   * (`todo-obligation-scope.ts`).
   */
  obligationEpochId?: string;
}
