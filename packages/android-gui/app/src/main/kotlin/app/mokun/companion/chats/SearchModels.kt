package app.mokun.companion.chats

import java.text.Normalizer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.JsonNull

/** Which chats the drawer search looks through; the two scopes a companion runtime can answer. */
enum class SearchScope(val wire: String, val kinds: List<String>) {
    All("all", listOf("chat", "project", "artifact")),
    Archived("archived", listOf("chat")),
}

/** One `searchEverything` hit, read leniently: a field a newer computer reshapes reads as absent. */
data class SearchHit(
    val kind: String,
    val id: String,
    val title: String,
    val subtitle: String,
    val modifiedAt: Double,
    val projectId: String?,
    val sessionId: String?,
    val archived: Boolean,
    val design: Boolean,
) {
    /** The chat a tap opens: the chat itself, or the one that made a file. */
    val chatId: String? get() = if (kind == "chat") id else sessionId

    companion object {
        fun of(element: JsonElement): SearchHit? {
            val row = element as? JsonObject ?: return null
            fun text(key: String) = (row[key] as? JsonPrimitive)?.takeUnless { it is JsonNull }?.contentOrNull
            val id = text("id")?.takeIf(String::isNotEmpty) ?: return null
            return SearchHit(
                kind = text("kind").orEmpty(), id = id, title = text("title").orEmpty(), subtitle = text("subtitle").orEmpty(),
                modifiedAt = (row["modifiedAt"] as? JsonPrimitive)?.doubleOrNull ?: 0.0,
                projectId = text("projectId"), sessionId = text("sessionId"),
                archived = (row["archived"] as? JsonPrimitive)?.booleanOrNull ?: false,
                design = (row["design"] as? JsonPrimitive)?.booleanOrNull ?: false,
            )
        }
    }
}

data class SearchResult(
    val chats: List<SearchHit> = emptyList(),
    val projects: List<SearchHit> = emptyList(),
    val artifacts: List<SearchHit> = emptyList(),
) {
    val isEmpty: Boolean get() = chats.isEmpty() && projects.isEmpty() && artifacts.isEmpty()

    /** Without the hits of Design-tab projects and of projects that no longer exist. */
    fun filtered(catalogIds: Set<String>?): SearchResult {
        val live = catalogIds?.plus(ProjectCatalog.GENERIC_ID)
        fun keep(hit: SearchHit, project: String?) = !hit.design && (live == null || project == null || project in live)
        return SearchResult(
            chats.filter { keep(it, it.projectId) },
            projects.filter { keep(it, it.id) },
            artifacts.filter { keep(it, it.projectId) },
        )
    }

    companion object {
        fun of(result: JsonObject?): SearchResult {
            fun hits(key: String) = (result?.get(key) as? JsonArray).orEmpty().mapNotNull(SearchHit::of)
            return SearchResult(hits("chats"), hits("projects"), hits("artifacts"))
        }

        fun params(query: String, scope: SearchScope, limit: Int = HITS_PER_GROUP): JsonObject = JsonObject(
            mapOf(
                "query" to JsonPrimitive(query),
                "scope" to JsonPrimitive(scope.wire),
                "kinds" to JsonArray(scope.kinds.map(::JsonPrimitive)),
                "limit" to JsonPrimitive(limit),
            ),
        )

        /** Hits per group: a phone screen reads a handful, the runtime caps it anyway. @provenance design */
        const val HITS_PER_GROUP = 12
    }
}

/** The match of a query inside a title, found with case and accents folded so "hausmeister" finds "Hausmeister". */
object SearchHighlight {
    /** The index ranges of [text] that match [query]; empty when nothing does. */
    fun ranges(text: String, query: String): List<IntRange> {
        val needle = fold(query.trim())
        if (needle.isEmpty()) return emptyList()
        // Folding can change the length (ß, ligatures), so the match runs over per-character folds mapped back to indices.
        val folded = StringBuilder()
        val origin = ArrayList<Int>()
        text.forEachIndexed { index, char ->
            val piece = fold(char.toString())
            folded.append(piece)
            repeat(piece.length) { origin.add(index) }
        }
        val out = ArrayList<IntRange>()
        var from = 0
        while (true) {
            val at = folded.indexOf(needle, from)
            if (at < 0) break
            out.add(origin[at]..origin[at + needle.length - 1])
            from = at + needle.length
        }
        return out
    }

    private fun fold(text: String): String =
        Normalizer.normalize(text, Normalizer.Form.NFD).filter { Character.getType(it) != Character.NON_SPACING_MARK.toInt() }.lowercase()
}
