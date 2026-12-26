/** The tool call shapes the turn-cycle families are written with. */

export const shell = (command: string) => ({ name: "shell_exec", args: { command } });
