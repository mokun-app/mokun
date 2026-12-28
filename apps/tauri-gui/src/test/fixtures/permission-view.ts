import type {
  PendingPermissionView,
  PermissionPresentationView
} from "../../application/interaction-store.js";
import type { PermissionAlwaysOptionView } from "../../application/permission-always-option.js";

/** An "always" scope as the runtime's dialog text carries it. */
export function alwaysOption(
  kind: PermissionAlwaysOptionView["kind"],
  value: string,
  label = value,
  help = label
): PermissionAlwaysOptionView {
  return { id: kind, kind, label, help, value, values: [value] };
}

/** A pending permission as the store reads it, with the dialog text the runtime would ship. */
export function pendingPermissionFixture(
  overrides: Partial<Omit<PendingPermissionView, "presentation">> & {
    presentation?: Partial<PermissionPresentationView>;
  } = {}
): PendingPermissionView {
  const { presentation, ...rest } = overrides;
  return {
    toolCallId: "c1",
    toolName: "shell_exec",
    reason: "",
    isPathPrompt: false,
    ...rest,
    presentation: {
      title: "Run this command?",
      subtitle: "shell exec",
      alwaysLabel: "Always",
      alwaysOptions: [],
      ...presentation
    }
  };
}
