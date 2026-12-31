/** What a run left behind at a path, whatever its steps did on the way (`checkpoints/checkpoint-net-changes.ts`). */
export interface RunNetChange {
  path: string;
  /** The path holds what it held before the run. */
  unchanged?: true;
  /** Lines against the state before the run; absent for a file not counted in lines. */
  additions?: number;
  deletions?: number;
}

export interface RunNetChanges {
  /** Of the paths asked for, those the run recorded, under the name they were asked by. */
  named: RunNetChange[];
  /** Files the run changed besides, a command's for the most part. */
  others: RunNetChange[];
}
