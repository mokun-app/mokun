package app.mokun.companion.designs

import app.mokun.client.wire.ChatProjectEntry
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.projects.bool
import app.mokun.companion.projects.items
import app.mokun.companion.projects.long
import app.mokun.companion.projects.num
import app.mokun.companion.projects.str
import kotlinx.serialization.json.JsonObject

/** One page of a design: a single HTML file. Pages of one folder are variants of the same design. */
internal data class DesignPage(val ref: String, val title: String?, val modifiedAt: Double) {
    /** What the page picker shows: the page's own title, else its file name without the extension. */
    val label: String get() = title?.takeIf { it.isNotEmpty() } ?: ref.substringAfterLast('/').substringBeforeLast('.')
}

/** The pages of one artifact folder, addressed through the chat that owns them. */
internal data class DesignUnit(val sessionId: String, val unit: String, val modifiedAt: Double, val pages: List<DesignPage>, val isDeck: Boolean, val exports: List<String>)

/** A page with the chat that owns it: what the viewer shows, comments on and asks a picture of. */
internal data class DesignPageRef(val sessionId: String, val page: DesignPage, val isDeck: Boolean, val exports: List<String>) {
    val id: String get() = "$sessionId/${page.ref}"

    /** Identifies the page as it is now: a changed page has another key, so its old picture is not reused. */
    val pictureKey: String get() = "$id@${page.modifiedAt.toLong()}"
}

/** One design of the Design tab: a design project, the folder it sits in (null: loose) and the chat its pages are read through. */
internal data class DesignSummary(val id: String, val name: String, val folderName: String?, val readingChatId: String)

internal object DesignListing {
    /** The units of a `listChatArtifactPreviews` reply; a unit without pages or a malformed row is skipped. Null when it is no listing. */
    fun decodeUnits(result: JsonObject): List<DesignUnit>? {
        if (result.bool("success") == false || result["units"] == null) return null
        return result.items("units").mapNotNull { raw ->
            val sessionId = raw.str("sessionId")?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            val unit = raw.str("unit")?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            val pages = raw.items("pages").mapNotNull { page ->
                val ref = page.str("ref")?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
                DesignPage(ref, page.str("title"), page.num("modifiedAt") ?: 0.0)
            }
            if (pages.isEmpty()) return@mapNotNull null
            val exports = (raw["exports"] as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull { (it as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { p -> p.isString }?.content }
            DesignUnit(sessionId, unit, raw.num("modifiedAt") ?: 0.0, pages, exports.any { it == "pptx" || it == "pptx_image" }, exports)
        }
    }

    /** Every page of a design, newest folder first, variants in the order the computer lists them. */
    fun pages(units: List<DesignUnit>): List<DesignPageRef> =
        units.sortedByDescending { it.modifiedAt }.flatMap { unit -> unit.pages.map { DesignPageRef(unit.sessionId, it, unit.isDeck, unit.exports) } }

    /** The designs the phone lists: every design project that has a chat, loose ones and folders alike, most recently worked on first. */
    fun summaries(catalog: List<ChatProjectEntry>, folderNames: Map<String, String>, designChats: List<SessionSummary>): List<DesignSummary> {
        val latest = HashMap<String, SessionSummary>()
        for (chat in designChats) {
            val project = chat.projectId ?: continue
            if ((latest[project]?.updatedAt ?: -1.0) < (chat.updatedAt ?: 0.0)) latest[project] = chat
        }
        return catalog.filter { it.isDesign }.mapNotNull { entry ->
            val chat = latest[entry.id] ?: return@mapNotNull null
            DesignSummary(entry.id, entry.displayName, entry.designFolderId?.let(folderNames::get), chat.id) to (chat.updatedAt ?: 0.0)
        }.sortedByDescending { it.second }.map { it.first }
    }
}

/** One comment on a design page (`listArtifactComments`). */
internal data class DesignComment(val id: String, val text: String, val fromMokun: Boolean, val resolved: Boolean, val sentAt: String?) {
    val isSent: Boolean get() = sentAt != null
}

/** A page's comments with the revision the next write must build on. */
internal data class DesignComments(val revision: Long = 0, val comments: List<DesignComment> = emptyList()) {
    val open: List<DesignComment> get() = comments.filterNot { it.resolved }

    companion object {
        /**
         * Reads a list, update or send reply. A refused write that carries the current pins (a stale revision)
         * reads as those pins; any other failure is null.
         */
        fun decode(result: JsonObject): DesignComments? {
            val ok = result.bool("success") == true || result.bool("conflict") == true || (result.bool("success") == null && result["comments"] != null)
            if (!ok) return null
            val rows = result.items("comments").mapNotNull { row ->
                val id = row.str("id")?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
                DesignComment(id, row.str("text").orEmpty(), row.str("author") == "mokun", row.bool("resolved") == true, row.str("sentAt")?.takeIf { it.isNotEmpty() })
            }
            return DesignComments(result.long("revision") ?: 0, rows)
        }

        fun isConflict(result: JsonObject): Boolean = result.bool("conflict") == true
    }
}
