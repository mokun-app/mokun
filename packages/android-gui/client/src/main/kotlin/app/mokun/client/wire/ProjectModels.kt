package app.mokun.client.wire

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

/** One chat project of the host's catalog (`listProjects`). */
@Serializable
public data class ChatProjectEntry(
    val id: String,
    val name: String = "",
    val workspaceRoot: String? = null,
    val icon: String? = null,
    val color: String? = null,
    val pinned: Boolean = false,
    val design: DesignFact? = null,
    val archived: Boolean = false,
    /** What the project is for, as its record states it. */
    val summary: String = "",
    /** Files the project keeps in context. */
    val documentCount: Int = 0,
    val instructionMarker: String? = null,
    /** The computer's place for the project; null from an older computer. */
    val order: Int? = null,
) {
    /** A Design-tab project (one design): the chat lists skip it, the Designs page lists it. */
    public val isDesign: Boolean get() = design != null

    /** The Design-tab folder the design sits in; null for a loose design. */
    public val designFolderId: String? get() = design?.folderId

    /** The name; a record without one reads as its id. */
    public val displayName: String get() = name.ifEmpty { id }

    public val hasInstructions: Boolean get() = !instructionMarker.isNullOrEmpty()
}

@Serializable
public data class DesignFact(val folderId: String? = null)

/** The `listProjects` reply. */
public object ProjectReplies {
    /** The rows of the catalog; a row a newer host reshapes is skipped. Null when the reply has no list. */
    public fun projects(result: JsonObject?): List<ChatProjectEntry>? {
        val list = result?.get("projects") as? JsonArray ?: return null
        return Wire.rows(ChatProjectEntry.serializer(), list)
    }

    /** The names of the Design tab's folders by folder id. */
    public fun designFolderNames(result: JsonObject?): Map<String, String> {
        val folders = result?.get("designFolders") as? JsonArray ?: return emptyMap()
        val names = LinkedHashMap<String, String>()
        for (folder in folders) {
            val entry = folder as? JsonObject ?: continue
            val id = entry.string("id") ?: continue
            val name = entry.string("name") ?: continue
            names.putIfAbsent(id, name)
        }
        return names
    }
}
