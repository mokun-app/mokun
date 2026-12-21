package app.mokun.kit

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement

private val json = Json { ignoreUnknownKeys = true }

private fun root(property: String): File =
    File(requireNotNull(System.getProperty(property)) { "$property is not set; run through Gradle" })

/** A contract table from `contracts/`, e.g. `contractJson("rail-beats")`. */
fun contractJson(name: String): JsonElement =
    json.parseToJsonElement(File(root("mokun.contracts"), "$name.json").readText())

/** A recorded host reply from `packages/ios-gui/Fixtures`, e.g. `fixtureJson("state")`. */
fun fixtureJson(name: String): JsonElement =
    json.parseToJsonElement(File(root("mokun.fixtures"), "$name.json").readText())
