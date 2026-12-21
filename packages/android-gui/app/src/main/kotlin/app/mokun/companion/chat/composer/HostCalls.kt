package app.mokun.companion.chat.composer

import app.mokun.client.api.ActionReply
import app.mokun.client.api.CompanionActions
import app.mokun.client.api.SendResult
import app.mokun.client.api.refusalReason
import app.mokun.client.wire.ApprovalMode
import java.util.Base64
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** One composer command of `listComposerCommands`: a slash command or an installed skill. */
internal data class CommandHint(val id: String, val label: String?, val detail: String?, val isSkill: Boolean)

/** One server of `listMcpServers`. */
internal data class McpServerRow(val name: String, val transport: String?, val bundled: Boolean, val scope: String?)

/**
 * The composer's calls to the computer, typed. Calls that act on one chat name it, so a focus change
 * elsewhere never routes a send, a stop or a queue change into another chat. A refusal is the reason
 * the computer gave, or one of the client's stable codes; the screens word them.
 */
internal class HostCalls(private val actions: CompanionActions) {
    suspend fun attach(sessionId: String, filename: String, bytes: ByteArray): AttachOutcome {
        val params = buildJsonObject {
            put("data", Base64.getEncoder().encodeToString(bytes))
            put("filename", filename)
        }
        return when (val reply = actions.call("attach", params, sessionId)) {
            is ActionReply.NoAnswer -> AttachOutcome.Rejected(AttachOutcome.Why.NoAnswer)
            is ActionReply.Answered -> when {
                reply.status == HTTP_TOO_LARGE -> AttachOutcome.Rejected(AttachOutcome.Why.TooLarge)
                reply.envelope == null -> AttachOutcome.Rejected(AttachOutcome.Why.Unreadable)
                reply.error != null -> AttachOutcome.Rejected(AttachOutcome.Why.Host, reply.error?.message)
                else -> AttachOutcome.of(reply.result, filename)
            }
        }
    }

    suspend fun detach(id: String) {
        actions.call("detach", buildJsonObject { put("id", id) })
    }

    suspend fun send(sessionId: String, text: String, attachmentIds: List<String>, servers: List<String>, clientMessageId: String): SendResult =
        actions.sendMessage(text, attachmentIds, servers, clientMessageId, sessionId)

    suspend fun edit(sessionId: String, messageId: String, text: String, attachmentIds: List<String>): SendResult {
        val params = buildJsonObject {
            put("messageId", messageId)
            put("text", text)
            if (attachmentIds.isNotEmpty()) put("attachments", stringArray(attachmentIds))
        }
        return SendResult.of(actions.call("editUserMessage", params, sessionId))
    }

    /** Stops the run of [sessionId] on the control lane; null when the computer took it. */
    suspend fun stop(sessionId: String): String? = actions.call("cancel", JsonObject(emptyMap()), sessionId).refusalReason()

    suspend fun removeQueued(sessionId: String, id: String?): String? =
        actions.call("clearComposerQueue", idParams(id), sessionId).refusalReason()

    suspend fun editQueued(sessionId: String, id: String?, text: String): String? {
        val params = buildJsonObject {
            id?.takeIf { it.isNotEmpty() }?.let { put("id", it) }
            put("text", text)
        }
        return actions.call("updateComposerQueue", params, sessionId).refusalReason()
    }

    suspend fun steerQueued(sessionId: String, id: String): String? =
        actions.call("steerComposerQueue", idParams(id), sessionId).refusalReason()

    suspend fun setApprovalMode(sessionId: String, mode: ApprovalMode): String? =
        actions.call("setApprovalMode", buildJsonObject { put("mode", mode.wire) }, sessionId).refusalReason()

    suspend fun setModel(sessionId: String, model: String, provider: String): String? {
        val params = buildJsonObject {
            put("model", model)
            if (provider.isNotEmpty()) put("provider", provider)
        }
        return actions.call("setModel", params, sessionId).refusalReason()
    }

    /** The stored thinking setting of the app on the computer; null when it did not say. */
    suspend fun thinkingMode(): String? {
        val reply = actions.call("getSettings") as? ActionReply.Answered ?: return null
        return (reply.result as? JsonObject)?.text("chatThinkingMode")?.trim()?.takeIf { it.isNotEmpty() }
    }

    suspend fun setThinkingMode(mode: String): Boolean =
        actions.call("setChatThinkingMode", buildJsonObject { put("mode", mode) }).refusalReason() == null

    suspend fun mcpServers(workspaceRoot: String?): List<McpServerRow> {
        val params = buildJsonObject { workspaceRoot?.let { put("workspaceRoot", it) } }
        val reply = actions.call("listMcpServers", params) as? ActionReply.Answered ?: return emptyList()
        return (reply.result as? JsonObject)?.objects("servers").orEmpty()
            .filter { it.flag("enabled") != false }
            .mapNotNull { row -> row.text("name")?.let { McpServerRow(it, row.text("transport"), row.flag("bundled") == true, row.text("scope")) } }
    }

    suspend fun commands(): List<CommandHint> {
        val reply = actions.call("listComposerCommands") as? ActionReply.Answered ?: return emptyList()
        return (reply.result as? JsonObject)?.objects("commands").orEmpty().mapNotNull { row ->
            row.text("id")?.let { CommandHint(it, row.text("label"), row.text("detail"), row.text("source") == "skill") }
        }
    }

    /** `createSession`: the new chat's id, or null when the computer did not make one. */
    suspend fun createSession(draft: DraftSpec): String? {
        val params = buildJsonObject {
            when {
                draft.repoId != null -> put("projectId", draft.repoId)
                draft.incognito -> put("incognito", true)
                draft.project != null -> put("chatProjectId", draft.project.id)
            }
        }
        val reply = actions.call("createSession", params) as? ActionReply.Answered ?: return null
        return (reply.result as? JsonObject)?.text("sessionId")
    }

    private fun idParams(id: String?): JsonObject = buildJsonObject { id?.takeIf { it.isNotEmpty() }?.let { put("id", JsonPrimitive(it)) } }

    private companion object {
        const val HTTP_TOO_LARGE = 413
    }
}
