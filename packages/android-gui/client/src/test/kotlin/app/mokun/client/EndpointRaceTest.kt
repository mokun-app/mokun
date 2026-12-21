package app.mokun.client

import app.mokun.client.connection.EndpointRace
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.coroutines.delay
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long

class EndpointRaceTest {
    @Test
    fun `the first origin that answers wins, as the shared table says`() {
        val cases = Json.parseToJsonElement(Contracts.text("companion-link.json"))
            .jsonObject.getValue("endpoints").jsonObject.getValue("race").jsonArray.map { it.jsonObject }
        assert(cases.isNotEmpty())
        for (case in cases) {
            val probes = case.getValue("probes").jsonArray.map { it.jsonObject }.associateBy { it.getValue("origin").jsonPrimitive.content }
            val winner = blocking {
                EndpointRace.firstAnswering(probes.keys.toList()) { origin ->
                    delay(probes.getValue(origin).getValue("delayMs").jsonPrimitive.long)
                    probes.getValue(origin).getValue("answers").jsonPrimitive.boolean
                }
            }
            assertEquals(case["expected"]?.jsonPrimitive?.contentOrNull, winner, case["name"]?.jsonPrimitive?.contentOrNull)
        }
    }
}
