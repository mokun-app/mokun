/**
 * The model's own one-line description of a step, for tools whose arguments are a program (a shell
 * command, a Python script): their text says nothing to a reader, so the rail shows this sentence
 * as the step's title instead. Optional — a call without it keeps the tool's catalog title. A tool
 * opts in by declaring this param; the rail reads the declaration, not a list of names.
 *
 * The key is declared right after the keys a model names first (the command, the input files) and
 * before the optional working keys: an order-enforcing grammar then drops at most a description
 * written late, never a working key (`code`) behind a description written early.
 */
export const STEP_DESCRIPTION_KEY = "description";

export const STEP_DESCRIPTION_PARAM = {
  type: "string",
  description: "Optional: what this does, in a few words in the user's language. Shown to the user."
} as const;
