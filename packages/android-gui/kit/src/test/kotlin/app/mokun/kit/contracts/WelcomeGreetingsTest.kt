package app.mokun.kit.contracts

import app.mokun.kit.contractJson
import app.mokun.kit.contracts.WelcomeGreetings.Pool
import app.mokun.kit.contracts.WelcomeGreetings.Surface
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class WelcomeGreetingsTest {
    @Test
    fun codeOnlyLinesAreTheTable() {
        val table = contractJson("welcome-greetings").jsonObject.getValue("codeOnly").jsonObject
        assertEquals(Pool.entries.map { it.key }.toSet(), table.keys)
        for (pool in Pool.entries) {
            val expected = table.getValue(pool.key).jsonArray.map { it.jsonPrimitive.int }.toSet()
            assertEquals(expected, pool.codeOnly, pool.key)
        }
    }

    @Test
    fun chatNeverDrawsACoderLineAndCodeDoesOnMonday() {
        val counts = Pool.entries.associateWith { 13 }
        // 2 = Monday (Calendar numbering), 9 = morning
        val chat = WelcomeGreetings.candidates(weekday = 2, hour = 9, poolLineCounts = counts)
        assertTrue(chat.none { it.number in it.pool.codeOnly })
        val code = WelcomeGreetings.candidates(2, 9, counts, Surface.CODE)
        assertTrue(code.any { it.pool == Pool.MONDAY && it.number == 6 })
        assertEquals("welcome_greetings_monday_g6", Line6.resourceKey)
    }

    @Test
    fun hourAndWeekdayPickThePools() {
        assertEquals(listOf(Pool.SUNDAY, Pool.EARLY_MORNING), WelcomeGreetings.pools(1, 5))
        assertEquals(listOf(Pool.DEEP_NIGHT), WelcomeGreetings.pools(3, 4))
        assertEquals(listOf(Pool.FRIDAY, Pool.LATE_NIGHT), WelcomeGreetings.pools(6, 23))
        assertEquals(listOf(Pool.SATURDAY, Pool.EVENING), WelcomeGreetings.pools(7, 20))
        assertEquals(listOf(Pool.MIDDAY), WelcomeGreetings.pools(4, 12))
        assertEquals(listOf(Pool.AFTERNOON), WelcomeGreetings.pools(4, 17))
    }

    private companion object {
        val Line6 = WelcomeGreetings.Line(Pool.MONDAY, 6)
    }
}
