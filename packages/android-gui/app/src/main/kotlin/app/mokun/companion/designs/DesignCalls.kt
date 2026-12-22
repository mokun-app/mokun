package app.mokun.companion.designs

import android.graphics.Bitmap
import android.util.Base64
import app.mokun.client.wire.ChatProjectEntry
import app.mokun.client.wire.ProjectReplies
import app.mokun.client.wire.SessionReplies
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.files.PictureDecoder
import app.mokun.companion.projects.HostLine
import app.mokun.companion.projects.HostResult
import app.mokun.companion.projects.bool
import app.mokun.companion.projects.str
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** What the Designs page reads to list: the design chats, the design projects and the folder names. */
internal data class DesignDirectory(val chats: List<SessionSummary>, val projects: List<ChatProjectEntry>, val folders: Map<String, String>)

/** How a send ended: sent with the pins as the computer now has them, or not sent with its reason when it gave one. */
internal sealed interface DesignSend {
    data class Sent(val comments: DesignComments?) : DesignSend

    data class Refused(val reason: String?) : DesignSend
}

/** The Design tab's read and comment calls the phone uses. Pages are always addressed through the chat that owns them. */
internal class DesignCalls(private val lineFor: (sessionId: String?) -> HostLine) {
    /** Null when the computer did not answer either list; the repository of chats drops design chats, so this reads its own. */
    suspend fun directory(): DesignDirectory? {
        val sessions = (lineFor(null).call("listSessions", JsonObject(emptyMap())) as? HostResult.Done)?.value
        val catalog = (lineFor(null).call("listProjects", buildJsonObject { put("includeArchivedProjects", JsonPrimitive(true)) }) as? HostResult.Done)?.value
        val chats = SessionReplies.sessions(sessions) ?: return null
        val projects = ProjectReplies.projects(catalog) ?: return null
        return DesignDirectory(chats.filter { it.isDesignProject }, projects, ProjectReplies.designFolderNames(catalog))
    }

    suspend fun units(chatId: String): List<DesignUnit>? =
        (lineFor(chatId).call("listChatArtifactPreviews", buildJsonObject { put("sessionId", chatId); put("scope", "project") }) as? HostResult.Done)
            ?.value?.let(DesignListing::decodeUnits)

    /** A page's picture, asked of the computer's renderer; null without one. */
    suspend fun thumbnail(page: DesignPageRef, maxEdge: Int): Bitmap? {
        val reply = lineFor(page.sessionId).call("getDesignPageThumbnail", buildJsonObject { put("sessionId", page.sessionId); put("path", page.page.ref) })
        val base64 = (reply as? HostResult.Done)?.value?.str("jpegBase64") ?: return null
        return withContext(Dispatchers.Default) {
            runCatching { Base64.decode(base64, Base64.DEFAULT) }.getOrNull()?.let { PictureDecoder.decode(it, maxEdge) }
        }
    }

    suspend fun comments(page: DesignPageRef): DesignComments? = (lineFor(page.sessionId).call("listArtifactComments", target(page)) as? HostResult.Done)?.value?.let(DesignComments::decode)

    /** Adds a page-level comment. A write built on a stale revision is tried once more on the revision the computer answered with; null when it was not saved. */
    suspend fun addComment(page: DesignPageRef, baseRevision: Long, text: String, wholePageLabel: String): DesignComments? {
        var revision = baseRevision
        repeat(2) {
            val params = buildJsonObject {
                put("sessionId", page.sessionId)
                put("path", page.page.ref)
                put("baseRevision", JsonPrimitive(revision))
                put("ops", buildJsonArray { add(addOp(text, wholePageLabel)) })
            }
            val reply = (lineFor(page.sessionId).call("updateArtifactComments", params) as? HostResult.Done)?.value ?: return null
            if (!DesignComments.isConflict(reply)) return DesignComments.decode(reply)
            revision = DesignComments.decode(reply)?.revision ?: return null
        }
        return null
    }

    /** Sends the page's comments (only [pinIds]) into the design's chat; the same [clientMessageId] never reaches the chat twice. */
    suspend fun send(page: DesignPageRef, pinIds: List<String>?, clientMessageId: String): DesignSend {
        val params = buildJsonObject {
            put("sessionId", page.sessionId)
            put("path", page.page.ref)
            put("clientMessageId", clientMessageId)
            pinIds?.let { ids -> put("pinIds", buildJsonArray { ids.forEach { add(JsonPrimitive(it)) } }) }
        }
        return when (val reply = lineFor(page.sessionId).call("sendArtifactComments", params)) {
            is HostResult.Done -> if (reply.value.bool("success") == false) DesignSend.Refused(reply.value.str("error")) else DesignSend.Sent(DesignComments.decode(reply.value))
            is HostResult.Refused -> DesignSend.Refused(reply.reason)
            HostResult.NoAnswer -> DesignSend.Refused(null)
        }
    }

    private fun target(page: DesignPageRef) = buildJsonObject { put("sessionId", page.sessionId); put("path", page.page.ref) }

    /** A phone cannot pick an element, so a comment is about the whole page: its `body`, which every page has. */
    private fun addOp(text: String, label: String) = buildJsonObject {
        put("op", "add")
        put("anchor", buildJsonObject {
            put("selector", "body")
            put("label", label)
            put("rect", buildJsonObject { put("x", 0); put("y", 0); put("width", 0); put("height", 0) })
            put("viewport", buildJsonObject { put("width", 0); put("height", 0) })
        })
        put("text", text)
    }
}
