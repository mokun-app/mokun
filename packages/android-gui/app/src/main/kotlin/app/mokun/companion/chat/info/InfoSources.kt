package app.mokun.companion.chat.info

import app.mokun.client.api.CompanionActions
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.net.HttpOutcome
import app.mokun.companion.projects.HostLine
import app.mokun.companion.projects.HostResult
import app.mokun.companion.projects.items
import app.mokun.companion.projects.str
import app.mokun.companion.projects.bool
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** A file listing that came back, or the reason it did not. */
sealed interface FilesResult {
    data class Listed(val files: List<ChatFile>) : FilesResult

    data object Failed : FilesResult
}

/** Where the chat's files come from; `GET api/artifacts/<id>` on the computer. */
fun interface FilesSource {
    suspend fun list(sessionId: String): FilesResult

    companion object {
        val None: FilesSource = FilesSource { FilesResult.Failed }

        fun over(connection: CompanionConnection): FilesSource = FilesSource { id ->
            val outcome = connection.routes.get("api/artifacts/$id")
            val body = (outcome as? HttpOutcome.Answered)?.takeIf { it.status == HTTP_OK }?.body
            val parsed = body?.let { runCatching { Json.parseToJsonElement(it) as? JsonObject }.getOrNull() }
            if (parsed == null) FilesResult.Failed else FilesResult.Listed(ChatFile.all(parsed, id))
        }
    }
}

private const val HTTP_OK = 200

/** One connector the chat's project can switch on, with whether it is on. */
/** [transport] and [scope] are the computer's own words; a bundled one says so in the phone's. */
data class ConnectorRow(val name: String, val enabled: Boolean, val transport: String? = null, val scope: String? = null, val bundled: Boolean = false)

/** The connectors of the computer for this chat's project, and the per-project choice kept on this phone. */
interface ConnectorSource {
    /** Null when the computer did not answer. */
    suspend fun connectors(workspaceRoot: String?, projectId: String): List<ConnectorRow>?

    suspend fun set(projectId: String, name: String, on: Boolean)

    companion object {
        val None: ConnectorSource = object : ConnectorSource {
            override suspend fun connectors(workspaceRoot: String?, projectId: String): List<ConnectorRow>? = null

            override suspend fun set(projectId: String, name: String, on: Boolean) = Unit
        }
    }
}

/** The enabled-connector choice per computer and project, as the composer keeps it too. */
interface EnabledConnectors {
    suspend fun enabled(projectId: String): Set<String>

    suspend fun set(projectId: String, name: String, on: Boolean)
}

/** `listMcpServers` read through [line], joined with what this phone has switched on for the project. */
class HostConnectors(private val line: HostLine, private val kept: EnabledConnectors) : ConnectorSource {
    override suspend fun connectors(workspaceRoot: String?, projectId: String): List<ConnectorRow>? {
        val params = buildJsonObject { workspaceRoot?.let { put("workspaceRoot", it) } }
        val reply = (line.call("listMcpServers", params) as? HostResult.Done)?.value ?: return null
        val on = kept.enabled(projectId)
        return reply.items("servers").filter { it.bool("enabled") != false }.mapNotNull { row -> row.str("name")?.let { ConnectorRow(it, it in on, row.str("transport"), row.str("scope"), row.bool("bundled") == true) } }
    }

    override suspend fun set(projectId: String, name: String, on: Boolean) = kept.set(projectId, name, on)
}

internal fun CompanionActions.line(): HostLine = HostLine.over(this)
