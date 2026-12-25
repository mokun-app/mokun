export interface ChatFolderFacts {
  /** The chat session root — where tools work unless a working folder is attached. */
  root: string;
  /** What this chat kept in the project library: the chat path it used (`artifacts/…`) and the file's absolute place now. */
  keptFiles: ReadonlyArray<{ from: string; abs: string }>;
}
