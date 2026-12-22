package app.mokun.companion.support

import app.mokun.client.connection.CompanionConnection
import app.mokun.client.connection.ConnectionConfig
import app.mokun.client.state.StateStore
import app.mokun.client.store.SavedHost
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.graph.ContractAssets
import app.mokun.companion.graph.HostCaller
import app.mokun.companion.graph.HostReply
import app.mokun.companion.seam.HostHandle
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** The two contract files the connection reads, taken from the repository's `contracts/` folder. */
object TestContracts {
    private val root = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "contracts") }.first { File(it, "companion-protocol-version.json").exists() }

    val assets: ContractAssets by lazy { ContractAssets { name -> File(root, name).readText() } }
}

/** A computer that was never started: its connection stays idle, its list is the given chats. */
object TestHosts {
    val saved = SavedHost(id = "h1", name = "Studio", baseUrl = "https://studio.lan:8443", fingerprint = "ab".repeat(32))

    fun handle(scope: CoroutineScope, sessions: List<SessionSummary>): HostHandle {
        val connection = CompanionConnection(
            host = saved, token = null, scope = scope, store = StateStore(scope),
            config = ConnectionConfig(lanes = TestContracts.assets.lanes, appProtocolVersion = TestContracts.assets.protocolVersion),
        )
        val body = buildJsonObject {
            put("sessions", buildJsonArray {
                sessions.forEach { chat ->
                    add(buildJsonObject {
                        put("id", chat.id)
                        put("title", chat.title)
                        put("updatedAt", chat.updatedAt ?: 1000.0)
                        chat.projectId?.let { put("projectId", it) }
                        chat.projectName?.let { put("projectName", it) }
                    })
                }
            })
        }
        val caller = HostCaller { method, _ -> if (method == "listSessions") HostReply.Ok(body) else HostReply.Failed }
        return HostHandle(saved, connection, ChatListRepository(caller), { error("no code surface in this test") })
    }
}
