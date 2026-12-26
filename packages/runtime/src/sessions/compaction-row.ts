import type { StoreMessage } from "../contracts/store-message.js";
import type {
  CompactionCheckpoint,
  CompactionStatus
} from "../contracts/compaction-checkpoint-types.js";
import { renderNoticeText } from "../display-catalog/notices.js";
import { BASE_DISPLAY_LOCALE } from "../utils/display-locale.js";

/** The fields of a checkpoint row that follow from its checkpoint (live commit and restore alike). */
export function compactionRowFields(
  checkpoint: CompactionCheckpoint
): Pick<StoreMessage, "text" | "noticeArgs" | "compaction"> {
  const status: CompactionStatus = checkpoint.status;
  const replacedMessages = status === "completed" ? checkpoint.replacedMessages : undefined;
  const noticeArgs = { status, ...(replacedMessages ? { replacedMessages } : {}) };
  return {
    text: renderNoticeText(BASE_DISPLAY_LOCALE, "context_compacted", noticeArgs) ?? "",
    noticeArgs,
    compaction: checkpoint
  };
}
