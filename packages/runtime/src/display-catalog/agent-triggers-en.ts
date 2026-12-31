import type { AgentTriggerWords } from "./agent-trigger-text-types.js";

/** The trigger phrases in the catalog language "en". */
export const AGENT_TRIGGER_TEXT_EN: AgentTriggerWords = {
  everyHour: "Every hour",
  everyHours: "Every {n} hours",
  everyHoursRestart: "Every {n} hours from {time}, starting over each day",
  everyMinutes: "Every {n} minutes",
  daily: "Every day at {time}",
  weekdays: "Weekdays at {time}",
  weekly: "Every {days} at {time}",
  once: "Once on {date} at {time}",
  monthly: "On the {day} of every month at {time}",
  monthlyWhereExists: "On the {day} of every month that has one, at {time}",
  custom: "Custom schedule: {expr}",
  folderPattern: "New {pattern} in {folder}",
  folderAny: "New files in {folder}",
  recursive: " (including subfolders)",
  pullRequest: {
    name: "Pull request: ",
    opened: "opened",
    checkFailed: "check failed",
    commented: "commented",
    mine: " (only mine)"
  },
  separator: ", ",
  lastSeparator: " and "
};
