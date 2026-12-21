package app.mokun.kit.contracts

import app.mokun.kit.contractJson
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals

class CompanionHostRankingTest {
    @Test
    fun everyCaseOfTheTable() {
        val cases = contractJson("companion-host-ranking").jsonObject.getValue("cases").jsonArray
        assertEquals(5, cases.size)
        for (case in cases) {
            val c = case.jsonObject
            val primary = c.getValue("primary").let { if (it is JsonNull) null else it.jsonPrimitive.content }
            val ranked = CompanionHostRanking.rank(
                c.getValue("addresses").jsonArray.map { it.jsonPrimitive.content },
                primary,
            )
            val expected = c.getValue("expected").jsonArray.map {
                val row = it.jsonObject
                val label = if (row.getValue("label").jsonPrimitive.content == "lan") {
                    CompanionHostRanking.Label.LAN
                } else {
                    CompanionHostRanking.Label.NETWORK
                }
                CompanionHostRanking.Entry(label, row.getValue("address").jsonPrimitive.content)
            }
            assertEquals(expected, ranked, c.getValue("name").jsonPrimitive.content)
        }
    }
}
