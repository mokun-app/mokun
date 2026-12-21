package app.mokun.companion.graph

import android.content.res.AssetManager
import app.mokun.client.api.MethodLanes
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive

/** The rule tables of `contracts/` the app stages as assets: which methods name a chat, which ride the control lane, the protocol number. */
class ContractAssets(private val read: (String) -> String) {
    constructor(assets: AssetManager) : this({ name -> assets.open("contracts/$name").bufferedReader().use { it.readText() } })

    val lanes: MethodLanes by lazy { MethodLanes.fromContracts(read(SESSION_SCOPED), read(CONTROL_LANE)) }

    val protocolVersion: Int by lazy {
        val table = Json.parseToJsonElement(read(PROTOCOL)) as JsonObject
        requireNotNull(table["protocolVersion"]?.jsonPrimitive?.intOrNull) { "companion-protocol-version.json has no protocolVersion" }
    }

    private companion object {
        const val SESSION_SCOPED = "ipc-session-scoped-methods.json"
        const val CONTROL_LANE = "ipc-control-lane-methods.json"
        const val PROTOCOL = "companion-protocol-version.json"
    }
}
