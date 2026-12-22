package app.mokun.companion.chats

import app.mokun.companion.graph.HostCaller
import app.mokun.companion.graph.HostReply
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/** A repo the computer can run code chats in, as `listCodeProjects` names it: a stable id, the folder name, whether its runtime is up. */
data class CodeProject(val projectId: String, val name: String, val live: Boolean)

/** The `listCodeProjects` answer; `enabled` is the computer's "allow code chats from the phone" switch. */
data class CodeProjectsReply(val enabled: Boolean = false, val projects: List<CodeProject> = emptyList()) {
    /** The Code row of the drawer: only while the computer allows code chats and has a repo to open. */
    val showsInDrawer: Boolean get() = enabled && projects.isNotEmpty()

    companion object {
        /** A reply an older computer cannot give reads as "no code" rather than an error. */
        fun of(result: JsonObject?): CodeProjectsReply {
            val rows = (result?.get("projects") as? JsonArray).orEmpty().mapNotNull { element ->
                val row = element as? JsonObject ?: return@mapNotNull null
                val id = (row["projectId"] as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotEmpty) ?: return@mapNotNull null
                CodeProject(id, (row["name"] as? JsonPrimitive)?.contentOrNull ?: id, (row["live"] as? JsonPrimitive)?.booleanOrNull ?: false)
            }
            return CodeProjectsReply((result?.get("enabled") as? JsonPrimitive)?.booleanOrNull ?: false, rows)
        }
    }
}

/** What the phone kept of the last `listCodeProjects` answer, so the Code row survives the computer being away. */
interface KeptCodeProjects {
    suspend fun load(): CodeProjectsReply?

    suspend fun save(reply: CodeProjectsReply)

    companion object {
        val None: KeptCodeProjects = object : KeptCodeProjects {
            override suspend fun load(): CodeProjectsReply? = null

            override suspend fun save(reply: CodeProjectsReply) = Unit
        }
    }
}

/**
 * The repos the phone may open code chats in; refreshed when the shell appears, when the drawer opens and on pull to refresh.
 * An answer is kept; when the computer gives none, the kept one stands, and without one the row is absent.
 */
class CodeCatalog(private val caller: HostCaller, private val kept: KeptCodeProjects = KeptCodeProjects.None) {
    private val _reply = MutableStateFlow(CodeProjectsReply())
    val reply: StateFlow<CodeProjectsReply> = _reply.asStateFlow()

    suspend fun refresh() {
        val answer = caller.call("listCodeProjects", JsonObject(emptyMap()))
        if (answer is HostReply.Ok) {
            val fresh = CodeProjectsReply.of(answer.result)
            _reply.value = fresh
            kept.save(fresh)
        } else {
            _reply.value = kept.load() ?: CodeProjectsReply()
        }
    }
}
