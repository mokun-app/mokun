package app.mokun.kit.link

import app.mokun.kit.contractJson
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.JsonArray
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

class CompanionLinkContractTest {
    private val contract = contractJson("companion-link").jsonObject
    private val endpoints = contract.getValue("endpoints").jsonObject

    private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.contentOrNull
    private fun JsonObject.strings(key: String): List<String> = getValue(key).jsonArray.map { it.jsonPrimitive.content }
    private fun JsonElement.items(): List<JsonObject> = jsonArray.map { it.jsonObject }
    private fun JsonObject.nullableStrings(key: String): List<String>? = (this[key] as? JsonArray)?.map { it.jsonPrimitive.content }

    @Test
    fun backoffDelays() {
        val backoff = contract.getValue("backoff").jsonObject
        assertEquals(backoff.getValue("ceiling").jsonPrimitive.doubleOrNull, ReconnectBackoff.CEILING_SECONDS)
        assertEquals(backoff.getValue("jitterFraction").jsonPrimitive.doubleOrNull, ReconnectBackoff.JITTER_FRACTION)
        val cases = backoff.getValue("cases").items()
        assertTrue(cases.isNotEmpty())
        for (case in cases) {
            val attempt = case.getValue("attempt").jsonPrimitive.intOrNull!!
            val unit = case.getValue("unit").jsonPrimitive.doubleOrNull!!
            assertEquals(case.getValue("expected").jsonPrimitive.doubleOrNull!!, ReconnectBackoff.delay(attempt, unit), 1e-9, "attempt $attempt unit $unit")
        }
    }

    @Test
    fun origins() {
        for (case in endpoints.getValue("origin").items()) {
            assertEquals(case.str("expected"), CompanionEndpoints.httpsOrigin(case.str("raw")!!), case.str("name"))
        }
    }

    @Test
    fun alternatesAndLearnedAndCandidates() {
        for (case in endpoints.getValue("alternates").items()) {
            assertEquals(case.strings("expected"), CompanionEndpoints.alternates(case.strings("raw"), case.str("primary")!!), case.str("name"))
        }
        for (case in endpoints.getValue("learned").items()) {
            assertEquals(
                case.strings("expected"),
                CompanionEndpoints.learned(case.strings("listed"), case.strings("known"), case.str("primary")!!),
                case.str("name"),
            )
        }
        for (case in endpoints.getValue("candidates").items()) {
            assertEquals(
                case.strings("expected"),
                CompanionEndpoints.candidates(case.str("baseURL")!!, case.strings("alternates"), case.str("lastWorking")),
                case.str("name"),
            )
        }
    }

    @Test
    fun healthEndpoints() {
        for (case in endpoints.getValue("health").items()) {
            assertEquals(case.nullableStrings("expected"), CompanionEndpoints.decodeHealth(case.str("body")!!), case.str("name"))
        }
    }

    @Test
    fun raceTakesTheFirstOriginThatAnswers() {
        assertEquals(CompanionEndpoints.PROBE_TIMEOUT_SECONDS, endpoints.getValue("probeTimeout").jsonPrimitive.doubleOrNull)
        for (case in endpoints.getValue("race").items()) {
            val probes = case.getValue("probes").items().associateBy { it.str("origin")!! }
            val winner = CompanionEndpoints.firstAnswering(probes.keys.toList()) { origin ->
                val probe = probes.getValue(origin)
                Thread.sleep(probe.getValue("delayMs").jsonPrimitive.intOrNull!!.toLong())
                probe.getValue("answers").jsonPrimitive.booleanOrNull!!
            }
            assertEquals(case.str("expected"), winner, case.str("name"))
        }
    }

    @Test
    fun pairingLinks() {
        for (case in contract.getValue("pairing").items()) {
            val name = case.str("name")
            val link = case.str("link")!!
            val payload = PairingPayload.parse(link)
            val expected = case["expected"] as? JsonObject
            if (expected == null) {
                assertNull(payload, name)
                assertNull(PairingFacts.of(link), name)
                continue
            }
            assertNotNull(payload, name)
            assertEquals(expected.str("url"), payload.url, name)
            assertEquals(expected.str("code"), payload.code, name)
            assertEquals(expected.str("fingerprint"), payload.fingerprint, name)
            assertEquals(expected.getValue("expiresAtMs").jsonPrimitive.doubleOrNull!!, payload.expiresAtMillis, 0.5, name)
            assertEquals(expected.strings("alternateURLs"), payload.alternateUrls, name)
            val facts = case.getValue("facts").jsonObject
            assertEquals(PairingFacts(facts.str("address")!!, facts.str("fingerprint")!!), PairingFacts.of(link), name)
        }
    }

    @Test
    fun aLinkIsExpiredFromItsExpiryOn() {
        val link = contract.getValue("pairing").items().first().str("link")!!
        val payload = assertNotNull(PairingPayload.parse(link))
        assertTrue(payload.isExpired(payload.expiresAtMillis))
        assertTrue(!payload.isExpired(payload.expiresAtMillis - 1))
    }

    @Test
    fun deepLinks() {
        for (case in contract.getValue("deepLink").items()) {
            val expected = case["expected"] as? JsonObject
            val route = CompanionDeepLink.route(case.str("url")!!)
            val want = when (expected?.str("route")) {
                null -> null
                "share" -> CompanionDeepLink.Share(expected.str("text")!!, expected.str("batch"))
                else -> CompanionDeepLink.Pair(expected.str("link")!!)
            }
            assertEquals(want, route, case.str("name"))
        }
    }

    @Test
    fun refusalsAndWakeAnswers() {
        for (case in contract.getValue("refusal").items()) {
            val refusal = SurfaceRefusal.decode(case.getValue("status").jsonPrimitive.intOrNull!!, case.str("body")!!)
            assertEquals(case.str("expected"), refusalName(refusal), case.str("name"))
            assertEquals(case.getValue("startable").jsonPrimitive.booleanOrNull, refusal.isStartable, case.str("name"))
        }
        for (case in contract.getValue("wakeAnswer").items()) {
            val answer = WakeAnswer.decode(case.str("body"), (case["status"] as? JsonPrimitive)?.intOrNull)
            assertEquals(case.str("expected"), answer.name.replaceFirstChar(Char::lowercase), case.str("name"))
        }
    }

    private fun refusalName(r: SurfaceRefusal): String =
        when (r) {
            SurfaceRefusal.CodeChatsDisabled -> "codeChatsDisabled"
            SurfaceRefusal.RuntimeNotRunning -> "runtimeNotRunning"
            SurfaceRefusal.RuntimeUnhealthy -> "runtimeUnhealthy"
            is SurfaceRefusal.Other -> "other:${r.status}"
        }

    private fun phase(name: String): CodeSurfacePhase =
        CodeSurfacePhase.entries.first { it.name.replaceFirstChar(Char::lowercase) == name }

    @Test
    fun wakeMachine() {
        val wake = contract.getValue("wake").jsonObject
        assertEquals(wake.getValue("maxAttempts").jsonPrimitive.intOrNull, CodeWakeMachine.MAX_ATTEMPTS)
        assertEquals(wake.getValue("rewakeEvery").jsonPrimitive.intOrNull, CodeWakeMachine.REWAKE_EVERY)
        for (script in wake.getValue("machine").items()) {
            val machine = CodeWakeMachine()
            for ((index, step) in script.getValue("steps").items().withIndex()) {
                val label = "${script.str("name")}, step ${index + 1}"
                val expect = step["expect"]
                when (step.str("op")) {
                    "refusal" -> {
                        val kind = step.str("kind")!!
                        val refusal = when (kind) {
                            "codeChatsDisabled" -> SurfaceRefusal.CodeChatsDisabled
                            "runtimeNotRunning" -> SurfaceRefusal.RuntimeNotRunning
                            "runtimeUnhealthy" -> SurfaceRefusal.RuntimeUnhealthy
                            else -> SurfaceRefusal.Other(502)
                        }
                        val e = expect!!.jsonObject
                        val want = when (e.str("step")) {
                            "wake" -> CodeWakeMachine.Step.Wake(e.getValue("retryAfter").jsonPrimitive.doubleOrNull!!)
                            "retry" -> CodeWakeMachine.Step.Retry(e.getValue("after").jsonPrimitive.doubleOrNull!!)
                            else -> CodeWakeMachine.Step.Finish(phase(e.str("phase")!!))
                        }
                        assertEquals(want, machine.onRefusal(refusal), label)
                    }
                    "afterWake" -> {
                        val answer = WakeAnswer.entries.first { it.name.replaceFirstChar(Char::lowercase) == step.str("answer") }
                        val want = (expect as? JsonPrimitive)?.contentOrNull?.let(::phase)
                        assertEquals(want, machine.afterWake(answer), label)
                    }
                    "attempts" -> assertEquals(expect!!.jsonPrimitive.intOrNull, machine.attempts, label)
                    "reset" -> machine.reset()
                    else -> error("unknown op in $label")
                }
            }
        }
    }

    @Test
    fun localHosts() {
        val hosts = contract.getValue("localHosts").items()
        assertTrue(hosts.isNotEmpty())
        for (case in hosts) {
            assertEquals(case.getValue("local").jsonPrimitive.booleanOrNull, LocalNetworkHost.isLocal(case.str("host")!!), "'${case.str("host")}'")
        }
    }
}
