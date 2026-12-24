/**
 * Activity labels for the shell frontdoor and its task tools, as display-catalog phrases. Split out of `tool-labels.ts` by tool
 * family; `undefined` means "not a tool of this family".
 */

import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { phrase } from "../presentation/display-catalog/render-phrase.js";
import { extractCommand, stringArg } from "./tool-label-args.js";

export function shellToolLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "shell_exec": {
      const command = extractCommand(parsedArgs);
      return command
        ? phrase("label.running_command", { command })
        : phrase("label.executing_command");
    }
    case "shell_start": {
      const command = extractCommand(parsedArgs);
      return command
        ? phrase("label.starting_background_named", { command })
        : phrase("label.starting_background_command");
    }
    case "shell_read": {
      const task = stringArg(parsedArgs.task_id);
      return task
        ? phrase("label.reading_output_for", { task })
        : phrase("label.reading_command_output");
    }
    case "shell_wait": {
      const task = stringArg(parsedArgs.task_id);
      return task ? phrase("label.waiting_on", { task }) : phrase("label.waiting_on_command");
    }
    case "shell_stdin": {
      const task = stringArg(parsedArgs.task_id);
      return task
        ? phrase("label.sending_input_to", { task })
        : phrase("label.sending_command_input");
    }
    case "shell_kill": {
      const task = stringArg(parsedArgs.task_id);
      return task ? phrase("label.stopping_task", { task }) : phrase("label.stopping_command");
    }
    case "shell_list":
      return phrase("label.listing_background_commands");
    case "shell_task": {
      const action = typeof parsedArgs.action === "string" ? parsedArgs.action.trim() : "";
      if (action === "read") return phrase("label.reading_command_output");
      if (action === "wait") return phrase("label.waiting_on_command");
      if (action === "stdin") return phrase("label.sending_command_input");
      if (action === "kill") return phrase("label.stopping_command");
      if (action === "list") return phrase("label.listing_background_commands");
      return phrase("label.managing_shell_task");
    }
    default:
      return undefined;
  }
}
