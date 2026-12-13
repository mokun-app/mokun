/**
 * The composer's blocking asks (Swift `ChatInputView`): the permission bar
 * and the ask-user bar, each built only while its ask is pending. The
 * composer dock hosts them — permission first, then the question — so this
 * hands back the two bodies instead of stacking cards. Both resolve through
 * the existing interaction round-trips; one shared busy / error pair is shown
 * on the top-most bar.
 */

import type { ReactNode } from "react";
import type {
  PendingPermissionView,
  PendingUserInputView
} from "../../application/interaction-store.js";
import type {
  UserInputMove,
  UserInputSubmission
} from "../../application/user-input-submission.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { PermissionInlineBar } from "./PermissionInlineBar.js";
import { UserInputInlineBar } from "./UserInputInlineBar.js";

export interface ComposerPrompts {
  permission: ReactNode | null;
  userInput: ReactNode | null;
}

export interface ComposerPromptInput {
  mode: ThemeMode;
  permission: PendingPermissionView | null;
  userInput: PendingUserInputView | null;
  busy: boolean;
  error: string | null;
  onAllow: () => void;
  onAllowAlways: (optionId: string) => void;
  onDeny: () => void;
  onSubmitAnswer: (submission: UserInputSubmission, move?: UserInputMove) => void;
  onBackAnswer: () => void;
  onCancelInput: () => void;
}

export function composerPrompts({
  mode,
  permission,
  userInput,
  busy,
  error,
  onAllow,
  onAllowAlways,
  onDeny,
  onSubmitAnswer,
  onBackAnswer,
  onCancelInput
}: ComposerPromptInput): ComposerPrompts {
  return {
    permission: permission ? (
      <PermissionInlineBar
        key={permission.toolCallId}
        mode={mode}
        prompt={permission}
        busy={busy}
        error={error}
        onAllow={onAllow}
        onAllowAlways={onAllowAlways}
        onDeny={onDeny}
      />
    ) : null,
    userInput: userInput ? (
      <UserInputInlineBar
        key={userInput.id}
        mode={mode}
        prompt={userInput}
        busy={busy}
        error={permission ? null : error}
        onSubmit={onSubmitAnswer}
        onBack={onBackAnswer}
        onCancel={onCancelInput}
      />
    ) : null
  };
}
