export type { ChatClientProfile, ChatToolCatalogGroup } from "./chat-tool-surface.js";

export {
  CHAT_TOOL_GROUP_ORDER,
  CHAT_TOOL_GROUP_LABELS,
  CHAT_TOOL_GROUP_MEMBERS
} from "./chat-tool-groups.js";

export {
  DESIGN_PROJECT_TOOL_NAMES,
  isToolAllowedForClientProfile,
  resolveChatClientProfile,
  resolveChatToolSurface,
  buildChatToolCatalog
} from "./chat-tool-surface.js";
