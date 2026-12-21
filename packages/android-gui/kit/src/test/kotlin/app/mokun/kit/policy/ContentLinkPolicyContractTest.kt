package app.mokun.kit.policy

import app.mokun.kit.contractJson
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

class ContentLinkPolicyContractTest {
    private val contract = contractJson("content-link-policy").jsonObject

    private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.contentOrNull
    private fun JsonObject.bool(key: String): Boolean = getValue(key).jsonPrimitive.booleanOrNull!!
    private fun JsonObject.num(key: String): Double = getValue(key).jsonPrimitive.doubleOrNull!!
    private fun JsonElement.items(): List<JsonObject> = jsonArray.map { it.jsonObject }
    private fun section(name: String): List<JsonObject> = contract.getValue(name).items().also { assertTrue(it.isNotEmpty(), name) }
    private fun chat(name: String): List<JsonObject> = contract.getValue("chatFile").jsonObject.getValue(name).items()

    private fun navType(name: String): NavigationType = NavigationType.entries.first { it.name.replaceFirstChar(Char::lowercase) == name }

    @Test
    fun externalTargets() {
        for (case in section("externalTarget")) {
            assertEquals(case.str("expected"), ArtifactLinkRule.externalTarget(case.str("url"), navType(case.str("navType")!!), case.bool("trusted")), case.str("name"))
        }
    }

    @Test
    fun clickScripts() {
        val clicks = contract.getValue("clicks").jsonObject
        assertEquals(clicks.num("lifetime"), ArtifactLinkClicks.LIFETIME_SECONDS)
        assertEquals(clicks.getValue("capacity").jsonPrimitive.intOrNull, ArtifactLinkClicks.CAPACITY)
        for (script in clicks.getValue("scripts").items()) {
            val state = ArtifactLinkClicks()
            for ((index, step) in script.getValue("steps").items().withIndex()) {
                val label = "${script.str("name")}, step ${index + 1}"
                when (step.str("op")) {
                    "record" -> state.record(step.str("href")!!, step.num("at"))
                    "consume" -> assertEquals(step.bool("expect"), state.consume(step.str("url")!!, step.num("at")), label)
                    "count" -> assertEquals(step.getValue("expect").jsonPrimitive.intOrNull, state.count, label)
                    else -> error("unknown op in $label")
                }
            }
        }
    }

    @Test
    fun activationScripts() {
        val activation = contract.getValue("activation").jsonObject
        assertEquals(activation.num("lifetime"), ArtifactUserActivation.LIFETIME_SECONDS)
        for (script in activation.getValue("scripts").items()) {
            val state = ArtifactUserActivation()
            for ((index, step) in script.getValue("steps").items().withIndex()) {
                val label = "${script.str("name")}, step ${index + 1}"
                when (step.str("op")) {
                    "record" -> state.record(step.num("at"))
                    "consume" -> assertEquals(step.bool("expect"), state.consume(step.num("at")), label)
                    else -> error("unknown op in $label")
                }
            }
        }
    }

    @Test
    fun pageOpens() {
        for (case in section("pageOpen")) {
            val url = case.str("url")!!
            val want = if (case.str("expected") == "open") PageOpen.Open(url) else PageOpen.Confirm(url)
            assertEquals(want, ArtifactLinkRule.pageRequestedOpen(url, case.bool("activated")), case.str("name"))
        }
    }

    @Test
    fun embeddedNavigation() {
        for (case in section("embeddedNavigation")) {
            val url = case.str("url")
            val want = when (case.str("expected")) {
                "allow" -> ArtifactEmbeddedNavigation.Decision.Allow
                "cancel" -> ArtifactEmbeddedNavigation.Decision.Cancel
                "openExternally" -> ArtifactEmbeddedNavigation.Decision.OpenExternally(url!!)
                else -> ArtifactEmbeddedNavigation.Decision.LoadAuthorized(url!!)
            }
            val got = ArtifactEmbeddedNavigation.decide(url, navType(case.str("navType")!!), case.str("document"), case.bool("trusted"), case.bool("isMainFrame"))
            assertEquals(want, got, case.str("name"))
        }
    }

    @Test
    fun remoteImagesAndOpenRoutes() {
        for (case in section("remoteImage")) {
            val raw = case.str("raw")!!
            val name = case.str("name")
            assertEquals(case.bool("isRemote"), RemoteImagePolicy.isRemote(raw), name)
            assertEquals(case.bool("autoModel"), RemoteImagePolicy.autoLoad(raw, ImageOrigin.ModelText), name)
            assertEquals(case.bool("autoPerson"), RemoteImagePolicy.autoLoad(raw, ImageOrigin.Person), name)
            assertEquals(case.str("hostLabel"), RemoteImagePolicy.hostLabel(raw), name)
        }
        for (case in section("openRoute")) {
            val schemes = case.getValue("externalSchemes").jsonArray.map { it.jsonPrimitive.content }.toSet()
            assertEquals(case.str("expected"), AppOpenRoute.decide(case.str("url")!!, schemes).name.replaceFirstChar(Char::lowercase), case.str("name"))
        }
    }

    private fun mcpLabel(raw: String, activated: Boolean): String =
        when (McpAppOpenLink.decide(raw, activated)) {
            McpAppOpenLink.Refuse -> "refuse"
            is McpAppOpenLink.Open -> "open"
            is McpAppOpenLink.Confirm -> "confirm"
        }

    @Test
    fun mcpOpenLinkEdges() {
        for (case in section("mcpOpenLink")) {
            assertEquals(case.str("expected"), mcpLabel(case.str("url")!!, case.bool("activated")), case.str("name"))
        }
    }

    @Test
    fun mcpOpenLinkSharedTable() {
        val cases = contractJson("mcp-app-open-link").jsonObject.getValue("cases").items()
        assertTrue(cases.size > 20)
        for (case in cases) {
            assertEquals(case.str("expect"), mcpLabel(case.str("url")!!, case.bool("activated")), "${case.str("url")} activated=${case.bool("activated")}")
        }
    }

    @Test
    fun chatFileLinks() {
        for (case in chat("refFor")) assertEquals(case.str("expected"), ChatFileLink.refForLink(case.str("url")!!, case.str("base")!!), case.str("name"))
        for (case in chat("refPath")) assertEquals(case.str("expected"), ChatFileLink.refForPath(case.str("path")!!, case.str("base")!!), case.str("name"))
        for (case in chat("refAddress")) assertEquals(case.str("expected"), ChatFileLink.refForAddress(case.str("address")!!, case.str("base")!!), case.str("name"))
        for (case in chat("namesMacPath")) assertEquals(case.bool("expected"), ChatFileLink.namesComputerPath(case.str("ref")!!), case.str("name"))
        for (case in chat("folder")) assertEquals(case.str("expected"), ChatFileLink.folder(case.str("ref")!!), case.str("name"))
        for (case in chat("chatBase")) assertEquals(case.str("expected"), ChatFileLink.chatBase(case.bool("isCode"), case.str("workspaceRoot")), case.str("name"))
        for (case in chat("link")) assertEquals(case.str("expected"), ChatFileLink.link(case.str("path")!!), case.str("name"))
    }
}
