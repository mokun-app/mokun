package app.mokun.kit.lists

import app.mokun.kit.contractJson
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlin.test.Test
import kotlin.test.assertEquals

class SessionListOrderTest {
    private val table = contractJson("session-list-order").jsonObject

    @Test
    fun archivedChatsFollowTheContractsOrderWithTiesByAscendingId() {
        val rows = table.getValue("rows").jsonArray.map { it.jsonObject }.map { row ->
            SessionRow(
                id = row.getValue("id").jsonPrimitive.content,
                updatedAt = row.getValue("updatedAt").jsonPrimitive.doubleOrNull,
                archivedAt = row["archivedAt"]?.jsonPrimitive?.doubleOrNull,
            )
        }
        val archived = rows.filter { it.isArchived }.map { it.id }.toSet()
        val expected = table.getValue("expected").jsonArray.map { it.jsonPrimitive.content }.filter { it in archived }
        assertEquals(expected, ChatsListLayout.archived(rows).map { it.id })
    }
}
