/** The words that describe an agent trigger in one line (`agent-runs/trigger-summary.ts`). */
export interface AgentTriggerWords {
  everyHour: string;
  /** `{n}` hours. */
  everyHours: string;
  /** `{n}` hours from `{time}`, when 24 is no multiple of `n`: the series starts over every day. */
  everyHoursRestart: string;
  /** `{n}` minutes. */
  everyMinutes: string;
  /** `{time}` as HH:MM. */
  daily: string;
  weekdays: string;
  /** `{days}` as weekday names, `{time}`. */
  weekly: string;
  /** `{date}` and `{time}`. */
  once: string;
  /** `{day}` of the month (an ordinal where the language has one), `{time}`. */
  monthly: string;
  /** `monthly` for a day (29 to 31) that some months lack: those months are skipped. */
  monthlyWhereExists: string;
  /** A cron expression no phrase describes: `{expr}`. */
  custom: string;
  /** New files matching `{pattern}` in the folder named `{folder}`. */
  folderPattern: string;
  folderAny: string;
  /** Appended to a folder phrase that watches subfolders too. */
  recursive: string;
  /** `name` leads the list of what starts a run; `mine` follows it when only the user's own count. */
  pullRequest: {
    name: string;
    opened: string;
    checkFailed: string;
    commented: string;
    mine: string;
  };
  /** Between weekday names, and before the last one. */
  separator: string;
  lastSeparator: string;
}
