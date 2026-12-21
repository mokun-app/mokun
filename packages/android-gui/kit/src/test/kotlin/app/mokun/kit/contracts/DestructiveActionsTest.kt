package app.mokun.kit.contracts

import app.mokun.kit.contractJson
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class DestructiveActionsTest {
    private val rows = contractJson("destructive-actions").jsonObject.getValue("actions").jsonArray.map { it.jsonObject }

    private fun shared(confirm: Boolean) = rows
        .filter { it["clients"] == null && it.getValue("confirm").jsonPrimitive.boolean == confirm }
        .map { it.getValue("id").jsonPrimitive.content }
        .toSet()

    @Test
    fun confirmIdsAreTheSharedConfirmRows() {
        assertEquals(shared(confirm = true), DestructiveActions.confirmIds)
    }

    @Test
    fun quietIdsAreTheSharedReversibleRows() {
        assertEquals(shared(confirm = false), DestructiveActions.quietIds)
    }

    @Test
    fun onlyIrreversibleActionsAsk() {
        assertTrue(DestructiveActions.needsConfirmation("memory.clearAll"))
        assertFalse(DestructiveActions.needsConfirmation("session.archive"))
        assertFalse(DestructiveActions.needsConfirmation("editor.reload"))
    }
}
