package app.mokun.kit.contracts

import app.mokun.kit.contractJson
import app.mokun.kit.contracts.NotificationLevels.Event
import app.mokun.kit.contracts.NotificationLevels.Level
import app.mokun.kit.contracts.NotificationLevels.RunActivity
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class NotificationLevelsTest {
    private val table = contractJson("notification-levels").jsonObject

    @Test
    fun levelsAndImportanceAreTheTable() {
        assertEquals(table.getValue("levels").jsonArray.map { it.jsonPrimitive.content }, Level.entries.map { it.wire })
        assertEquals(table.getValue("defaultLevel").jsonPrimitive.content, Level.default.wire)
        assertEquals(Level.default, Level.fromSetting("loud"))
        assertEquals(Level.default, Level.fromSetting(null))
        val importance = table.getValue("importance").jsonObject
        assertEquals(importance.keys, Event.entries.map { it.wire }.toSet())
        for (event in Event.entries) {
            assertEquals(importance.getValue(event.wire).jsonPrimitive.content == "important", event.isImportant, event.wire)
        }
    }

    @Test
    fun everyRoutingCase() {
        for (case in table.getValue("cases").jsonArray) {
            val c = case.jsonObject
            val event = requireNotNull(Event.fromWire(c.getValue("event").jsonPrimitive.content))
            val posted = NotificationLevels.shouldPost(
                event,
                Level.fromSetting(c.getValue("level").jsonPrimitive.content),
                c.getValue("appActive").jsonPrimitive.boolean,
                c.getValue("sessionFocused").jsonPrimitive.boolean,
            )
            assertEquals(c.getValue("notify").jsonPrimitive.boolean, posted, c.getValue("name").jsonPrimitive.content)
        }
    }

    @Test
    fun outcomesBecomeEvents() {
        val outcomes = table.getValue("outcomeEvents").jsonObject
        for ((outcome, value) in outcomes) {
            val expected = if (value is JsonNull) null else Event.fromWire(value.jsonPrimitive.content)
            val actual = if (outcome == "released") {
                NotificationLevels.runEndEvent(null)
            } else {
                NotificationLevels.runEndEvent(RunActivity(outcome = outcome))
            }
            assertEquals(expected, actual, outcome)
        }
        assertEquals(Event.RUN_FAILED, NotificationLevels.runEndEvent(RunActivity(phase = "failed")))
        assertEquals(Event.RUN_COMPLETED, NotificationLevels.runEndEvent(RunActivity()))
        assertNull(NotificationLevels.runEndEvent(RunActivity(outcome = "cancelled", phase = "failed")))
    }
}
