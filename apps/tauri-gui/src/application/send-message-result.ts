/** What the runtime answered to a send: taken, queued, or refused with its reason. */

import { readProviderRemedy, type ProviderRemedy } from "../domain/failure-notice.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

export interface SendMessageResult {
  ok: boolean;
  queued: boolean;
  reason?: string;
  /** Runtime refusal code (e.g. `attachment_missing`, `attachment_message_limit`). */
  code?: string;
  /** Attachment ids the runtime no longer knows (`attachment_missing`). */
  missing?: string[];
  /** Where the refusal is fixed (`provider_unselected`: Providers). */
  remedy?: ProviderRemedy;
  /** No answer came (timeout, dropped connection): the runtime may hold the message. */
  unknown?: true;
}

export function readSendResult(result: unknown): SendMessageResult {
  if (!isRecord(result) || result.success !== true) {
    const reason =
      isRecord(result) && typeof result.reason === "string"
        ? result.reason
        : uiText("app.domain.chat.sendRejected");
    const rejected: SendMessageResult = { ok: false, queued: false, reason };
    if (isRecord(result) && typeof result.code === "string") rejected.code = result.code;
    const remedy = isRecord(result) ? readProviderRemedy(result.remedy) : null;
    if (remedy) rejected.remedy = remedy;
    if (isRecord(result) && Array.isArray(result.missing)) {
      rejected.missing = result.missing.filter((id): id is string => typeof id === "string");
    }
    return rejected;
  }
  return {
    ok: true,
    queued: result.queued === true,
    ...(typeof result.reason === "string" ? { reason: result.reason } : {})
  };
}
